import { getDb, PostgresDbAdapter } from "@/lib/db";

/**
 * Centralized runtime migration runner (API_OPTIMIZATION_PLAN item 11).
 *
 * Each migration runs AT MOST ONCE per process (module-level promise cache) —
 * replacing the old pattern of running CREATE TABLE / ALTER TABLE on every
 * request, which wasted latency and risked racing cold-start deadlocks.
 *
 * Migrations are idempotent (`IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`) so
 * the first request on any deployment converges the schema safely.
 */

type Migration = {
  name: string;
  run: (db: PostgresDbAdapter) => Promise<void>;
};

const migrations: Migration[] = [
  {
    name: "students_can_id",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db.exec("ALTER TABLE students ADD COLUMN IF NOT EXISTS can_id VARCHAR(100)").catch(() => {});
      } else {
        await db.exec("ALTER TABLE students ADD COLUMN can_id VARCHAR(100)").catch(() => {});
      }
    }
  },
  {
    name: "audit_logs_extended_columns",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db.exec(`
          ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS old_status TEXT;
          ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS new_status TEXT;
          ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS reason TEXT;
          ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS changed_by TEXT;
        `).catch(() => {});
      } else {
        for (const col of ["old_status", "new_status", "reason", "changed_by"]) {
          await db.exec(`ALTER TABLE audit_logs ADD COLUMN ${col} TEXT;`).catch(() => {});
        }
      }
    }
  },
  {
    name: "mentor_nps_monthly_cache",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS mentor_nps_monthly (
          id SERIAL PRIMARY KEY,
          college_name TEXT NOT NULL,
          month_key TEXT NOT NULL,
          nps_index INTEGER,
          promoters INTEGER DEFAULT 0,
          passives INTEGER DEFAULT 0,
          detractors INTEGER DEFAULT 0,
          total_responses INTEGER DEFAULT 0,
          avg_rating NUMERIC,
          mentor_count INTEGER DEFAULT 0,
          payload TEXT,
          synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (college_name, month_key)
        );
      `);
    }
  },
  {
    name: "student_interview_slots_table",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS student_interview_slots (
          id VARCHAR(255) PRIMARY KEY,
          interview_id VARCHAR(255) NOT NULL,
          allocation_id VARCHAR(255) NOT NULL,
          student_id VARCHAR(255),
          student_name VARCHAR(255),
          mentor_id VARCHAR(255) NOT NULL,
          mentor_name VARCHAR(255) NOT NULL,
          college_id VARCHAR(255) NOT NULL,
          slot_start_time VARCHAR(100) NOT NULL,
          slot_end_time VARCHAR(100) NOT NULL,
          status VARCHAR(100) DEFAULT 'scheduled',
          subject VARCHAR(255),
          target_date VARCHAR(50),
          gmeet_link TEXT,
          gcal_link TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);
    }
  },
  {
    name: "student_interviews_columns",
    run: async (db) => {
      const stmts = [
        "ALTER TABLE student_interviews ADD COLUMN IF NOT EXISTS assigned_mentor_ids TEXT",
        "ALTER TABLE student_interviews ADD COLUMN IF NOT EXISTS accepted_capacity INTEGER DEFAULT 0",
        "ALTER TABLE student_interviews ADD COLUMN IF NOT EXISTS allocated_students INTEGER DEFAULT 0",
        "ALTER TABLE student_interviews ADD COLUMN IF NOT EXISTS remaining_students INTEGER DEFAULT 0",
        "ALTER TABLE student_interviews ADD COLUMN IF NOT EXISTS preferred_start_time VARCHAR(100) DEFAULT '09:00 AM'",
        "ALTER TABLE student_interviews ADD COLUMN IF NOT EXISTS gmeet_link TEXT",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS gmeet_link TEXT",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS gcal_link TEXT",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS subject VARCHAR(255)",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS target_date VARCHAR(50)",
      ];
      for (const sql of stmts) {
        await db.exec(sql).catch((err) => {
          console.warn(`[migrations] ${sql.slice(0, 60)}... failed:`, err?.message);
        });
      }
    }
  },
  {
    name: "sme_availability_table",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS sme_availability (
          id TEXT PRIMARY KEY,
          sme_id TEXT NOT NULL,
          day_of_week TEXT NOT NULL,
          start_time TEXT NOT NULL,
          end_time TEXT NOT NULL,
          slot_type TEXT DEFAULT 'demo',
          is_active INTEGER DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
      `);
      await db.exec("ALTER TABLE sme_availability ADD COLUMN IF NOT EXISTS slot_type TEXT DEFAULT 'demo';").catch(() => {});
      await db.exec("ALTER TABLE sme_availability ADD COLUMN IF NOT EXISTS notes TEXT;").catch(() => {});
    }
  },
  {
    name: "sme_availability_seed",
    run: async (db) => {
      const countRes = await db.get("SELECT COUNT(*) as count FROM sme_availability");
      if (!countRes || Number(countRes.count) !== 0) return;
      const smes = await db.all("SELECT id FROM sme_users");
      if (smes.length === 0) return;

      // One multi-row insert instead of 5 round trips per SME. The old per-row
      // catch swallowed failures and still recorded the migration as applied,
      // leaving a partially seeded table that was never retried. A single
      // statement is atomic, and ON CONFLICT keeps the adapter's retry safe.
      const placeholders: string[] = [];
      const params: any[] = [];
      for (const s of smes) {
        for (const d of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) {
          placeholders.push("(?, ?, ?, ?, ?, 'demo', 1)");
          params.push(`sme_avail_${s.id}_${d.toLowerCase()}_1`, s.id, d, "09:00 AM", "05:30 PM");
        }
      }
      await db.run(
        `INSERT INTO sme_availability (id, sme_id, day_of_week, start_time, end_time, slot_type, is_active)
         VALUES ${placeholders.join(", ")}
         ON CONFLICT (id) DO NOTHING`,
        params
      );
    }
  },
  {
    name: "users_columns",
    run: async (db) => {
      const stmts = [
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT FALSE",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login TEXT DEFAULT NULL",
      ];
      for (const sql of stmts) {
        await db.exec(sql).catch((err) => {
          console.warn(`[migrations] ${sql.slice(0, 60)}... failed:`, err?.message);
        });
      }
    }
  },
  {
    // ROLE_UI_AUDIT T2: stable request-type marker so late-punch CAM approvals can
    // be matched without string-matching the free-text reason field.
    name: "feedback_reports_table",
    run: async (db) => {
      // Feedback submitted from the global "Send Feedback" modal in DashboardLayout.
      // Viewed/resolved in the Admin → Feedback tab.
      await db.exec(`
        CREATE TABLE IF NOT EXISTS feedback_reports (
          id VARCHAR(255) PRIMARY KEY,
          user_id VARCHAR(255),
          user_role VARCHAR(100),
          type VARCHAR(100),
          title TEXT,
          description TEXT,
          status VARCHAR(50) DEFAULT 'pending',
          admin_notes TEXT,
          resolved_by VARCHAR(255),
          resolved_at TEXT,
          created_at TEXT
        );
      `);
      const cols = [
        "ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS admin_notes TEXT",
        "ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS resolved_by VARCHAR(255)",
        "ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS resolved_at TEXT",
        "ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS user_name VARCHAR(255)",
        "ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS college_id VARCHAR(255)",
        "ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS college_name VARCHAR(255)",
        "ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS department VARCHAR(255)",
        "ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS register_number VARCHAR(255)",
        "ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS contact_info VARCHAR(255)",
      ];
      for (const sql of cols) {
        await db.exec(sql).catch(() => {});
      }
      await db.exec("CREATE INDEX IF NOT EXISTS idx_feedback_reports_created ON feedback_reports(created_at DESC)").catch(() => {});
    }
  },
  {
    name: "handover_requests_request_type",
    run: async (db) => {
      await db.exec("ALTER TABLE handover_requests ADD COLUMN IF NOT EXISTS request_type TEXT DEFAULT NULL");
    }
  },
  {
    name: "cm_attendance_and_leave_tables",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS cm_attendance (
          id VARCHAR(255) PRIMARY KEY,
          cam_id VARCHAR(255) NOT NULL,
          college_id VARCHAR(255) NOT NULL,
          date_str VARCHAR(32) NOT NULL,
          status VARCHAR(64) NOT NULL,
          punch_in_time VARCHAR(32),
          punch_out_time VARCHAR(32),
          reason TEXT,
          approved_by VARCHAR(255),
          approval_status VARCHAR(32) DEFAULT 'pending',
          approval_notes TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (cam_id, date_str)
        );

        CREATE TABLE IF NOT EXISTS cm_leave_requests (
          id VARCHAR(255) PRIMARY KEY,
          cam_id VARCHAR(255) NOT NULL,
          college_id VARCHAR(255) NOT NULL,
          kam_id VARCHAR(255),
          request_type VARCHAR(64) NOT NULL,
          start_date VARCHAR(32) NOT NULL,
          end_date VARCHAR(32) NOT NULL,
          start_time VARCHAR(32),
          end_time VARCHAR(32),
          reason TEXT NOT NULL,
          status VARCHAR(32) DEFAULT 'pending',
          approved_by VARCHAR(255),
          rejection_reason TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_cm_att_cam_date ON cm_attendance(cam_id, date_str);
        CREATE INDEX IF NOT EXISTS idx_cm_att_college_date ON cm_attendance(college_id, date_str);
        CREATE INDEX IF NOT EXISTS idx_cm_leave_cam ON cm_leave_requests(cam_id);
        CREATE INDEX IF NOT EXISTS idx_cm_leave_kam ON cm_leave_requests(kam_id);
        CREATE INDEX IF NOT EXISTS idx_cm_leave_college ON cm_leave_requests(college_id);
        CREATE INDEX IF NOT EXISTS idx_cm_leave_status ON cm_leave_requests(status);
      `).catch((err: any) => {
        console.warn("[migrations] cm_attendance_and_leave_tables error:", err?.message || err);
      });
    }
  },
  {
    name: "student_achievements_table",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      await db.exec(`
        CREATE TABLE IF NOT EXISTS student_achievements (
          id VARCHAR(255) PRIMARY KEY,
          college_id VARCHAR(255) NOT NULL,
          title TEXT NOT NULL,
          topic TEXT,
          category VARCHAR(100) DEFAULT 'Hackathon & Competitions',
          description TEXT,
          date_str VARCHAR(50) NOT NULL,
          badge VARCHAR(100) DEFAULT 'Winner',
          reward_prize TEXT,
          event_name TEXT,
          proof_link TEXT,
          photos TEXT,
          student_ids TEXT,
          student_names TEXT,
          added_by VARCHAR(255) DEFAULT 'Campus Manager',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `).catch(() => {});

      if (isPg) {
        await db.exec("ALTER TABLE student_achievements ADD COLUMN IF NOT EXISTS topic TEXT;").catch(() => {});
        await db.exec("ALTER TABLE student_achievements ADD COLUMN IF NOT EXISTS participation_type TEXT DEFAULT 'individual';").catch(() => {});
        await db.exec("ALTER TABLE student_achievements ADD COLUMN IF NOT EXISTS team_name TEXT;").catch(() => {});
        await db.exec("ALTER TABLE student_achievements ADD COLUMN IF NOT EXISTS achievement_level TEXT DEFAULT 'National Level';").catch(() => {});
        await db.exec("ALTER TABLE student_achievements ADD COLUMN IF NOT EXISTS organizer TEXT;").catch(() => {});
      } else {
        await db.exec("ALTER TABLE student_achievements ADD COLUMN topic TEXT;").catch(() => {});
        await db.exec("ALTER TABLE student_achievements ADD COLUMN participation_type TEXT;").catch(() => {});
        await db.exec("ALTER TABLE student_achievements ADD COLUMN team_name TEXT;").catch(() => {});
        await db.exec("ALTER TABLE student_achievements ADD COLUMN achievement_level TEXT;").catch(() => {});
        await db.exec("ALTER TABLE student_achievements ADD COLUMN organizer TEXT;").catch(() => {});
      }

      await db.exec("CREATE INDEX IF NOT EXISTS idx_achieve_college ON student_achievements(college_id)").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_achieve_datestr ON student_achievements(date_str)").catch(() => {});
    }
  },
  {
    name: "academic_calendar_tables",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      await db.exec(`
        CREATE TABLE IF NOT EXISTS academic_years (
          year_name VARCHAR(100) PRIMARY KEY
        );
      `).catch(() => {});

      if (isPg) {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS academic_events (
            id VARCHAR(255) PRIMARY KEY,
            name TEXT NOT NULL,
            date VARCHAR(50) NOT NULL,
            end_date VARCHAR(50),
            "desc" TEXT,
            category VARCHAR(100) DEFAULT 'Coding Fest & Hackathon',
            department VARCHAR(100) DEFAULT 'All Departments',
            audience VARCHAR(100) DEFAULT 'All Campus',
            status VARCHAR(50) DEFAULT 'Upcoming',
            venue TEXT,
            college_id VARCHAR(255),
            photos TEXT,
            coordinator TEXT,
            chief_guest TEXT,
            registration_link TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          );
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS end_date VARCHAR(50);
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS "desc" TEXT;
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS category VARCHAR(100) DEFAULT 'Coding Fest & Hackathon';
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS department VARCHAR(100) DEFAULT 'All Departments';
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS audience VARCHAR(100) DEFAULT 'All Campus';
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Upcoming';
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS venue TEXT;
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS college_id VARCHAR(255);
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS photos TEXT;
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS coordinator TEXT;
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS chief_guest TEXT;
          ALTER TABLE academic_events ADD COLUMN IF NOT EXISTS registration_link TEXT;
        `).catch(() => {});
      } else {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS academic_events (
            id VARCHAR(255) PRIMARY KEY,
            name TEXT NOT NULL,
            date VARCHAR(50) NOT NULL,
            end_date VARCHAR(50),
            "desc" TEXT,
            category VARCHAR(100) DEFAULT 'Coding Fest & Hackathon',
            department VARCHAR(100) DEFAULT 'All Departments',
            audience VARCHAR(100) DEFAULT 'All Campus',
            status VARCHAR(50) DEFAULT 'Upcoming',
            venue TEXT,
            college_id VARCHAR(255),
            photos TEXT,
            coordinator TEXT,
            chief_guest TEXT,
            registration_link TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          );
        `).catch(() => {});
        const addCols = [
          "ALTER TABLE academic_events ADD COLUMN end_date VARCHAR(50)",
          'ALTER TABLE academic_events ADD COLUMN "desc" TEXT',
          "ALTER TABLE academic_events ADD COLUMN category VARCHAR(100) DEFAULT 'Coding Fest & Hackathon'",
          "ALTER TABLE academic_events ADD COLUMN department VARCHAR(100) DEFAULT 'All Departments'",
          "ALTER TABLE academic_events ADD COLUMN audience VARCHAR(100) DEFAULT 'All Campus'",
          "ALTER TABLE academic_events ADD COLUMN status VARCHAR(50) DEFAULT 'Upcoming'",
          "ALTER TABLE academic_events ADD COLUMN venue TEXT",
          "ALTER TABLE academic_events ADD COLUMN college_id VARCHAR(255)",
          "ALTER TABLE academic_events ADD COLUMN photos TEXT",
          "ALTER TABLE academic_events ADD COLUMN coordinator TEXT",
          "ALTER TABLE academic_events ADD COLUMN chief_guest TEXT",
          "ALTER TABLE academic_events ADD COLUMN registration_link TEXT",
        ];
        for (const sql of addCols) {
          await db.exec(sql).catch(() => {});
        }
      }
      await db.exec("CREATE INDEX IF NOT EXISTS idx_ac_events_college ON academic_events(college_id)").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_ac_events_date ON academic_events(date)").catch(() => {});
    }
  },
  {
    // Weekly Plan ↔ Academic Tracker linkage: provenance columns on academic_tracker
    // so conduction entries created during attendance marking can be traced back to
    // the approved mentor weekly plan they verify.
    name: "academic_tracker_weekly_plan_link",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db.exec(`
          ALTER TABLE academic_tracker ADD COLUMN IF NOT EXISTS weekly_plan_id TEXT;
          ALTER TABLE academic_tracker ADD COLUMN IF NOT EXISTS weekly_plan_week INTEGER;
        `).catch(() => {});
      } else {
        await db.exec("ALTER TABLE academic_tracker ADD COLUMN weekly_plan_id TEXT;").catch(() => {});
        await db.exec("ALTER TABLE academic_tracker ADD COLUMN weekly_plan_week INTEGER;").catch(() => {});
      }
    }
  },
  {
    // Mentor Skill Development Tracker: SME verdicts per mentor × skill subject
    // × week (scope = week | demo | topic). Demo-scope rows are auto-created when
    // an SME evaluates a demo in /api/demo-sessions ("cleared" when marks pass).
    name: "mentor_skill_clearances",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS mentor_skill_clearances (
          id TEXT PRIMARY KEY,
          college_id TEXT,
          mentor_id TEXT NOT NULL,
          mentor_name TEXT,
          subject TEXT NOT NULL,
          subject_type TEXT DEFAULT 'Skill',
          week_number INTEGER NOT NULL,
          scope TEXT NOT NULL DEFAULT 'week',
          topic TEXT,
          demo_session_id TEXT,
          weekly_plan_id TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          score INTEGER,
          remarks TEXT,
          verified_by TEXT,
          verified_at TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT
        );
      `).catch(() => {});
      const cols = [
        "ALTER TABLE mentor_skill_clearances ADD COLUMN mentor_name TEXT",
        "ALTER TABLE mentor_skill_clearances ADD COLUMN subject_type TEXT DEFAULT 'Skill'",
        "ALTER TABLE mentor_skill_clearances ADD COLUMN weekly_plan_id TEXT",
        "ALTER TABLE mentor_skill_clearances ADD COLUMN updated_at TEXT",
        "ALTER TABLE mentor_skill_clearances ADD COLUMN submission_link TEXT"
      ];
      for (const sql of cols) {
        await db.exec(sql).catch(() => {});
      }
      await db.exec("CREATE INDEX IF NOT EXISTS idx_skill_clearances_mentor ON mentor_skill_clearances(mentor_id, subject, week_number)").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_skill_clearances_college ON mentor_skill_clearances(college_id)").catch(() => {});
    }
  },
  {
    name: "mentor_weekly_plans",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS mentor_weekly_plans (
          id VARCHAR(255) PRIMARY KEY,
          college_id VARCHAR(255) NOT NULL,
          mentor_id VARCHAR(255) NOT NULL,
          mentor_name VARCHAR(255),
          department VARCHAR(255),
          subject VARCHAR(255) NOT NULL,
          class_group VARCHAR(255) NOT NULL,
          week_number INTEGER NOT NULL,
          start_date VARCHAR(50),
          end_date VARCHAR(50),
          unit VARCHAR(255),
          topics_planned TEXT,
          session_plan TEXT,
          learning_objectives TEXT,
          teaching_mode VARCHAR(50) DEFAULT 'Offline',
          material_url TEXT,
          status VARCHAR(50) DEFAULT 'Submitted',
          cam_feedback TEXT,
          sme_remarks TEXT,
          verified_by VARCHAR(255),
          verified_at VARCHAR(100),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);
      const cols = [
        "ALTER TABLE mentor_weekly_plans ADD COLUMN start_date VARCHAR(50)",
        "ALTER TABLE mentor_weekly_plans ADD COLUMN end_date VARCHAR(50)",
        "ALTER TABLE mentor_weekly_plans ADD COLUMN sme_remarks TEXT",
        "ALTER TABLE mentor_weekly_plans ADD COLUMN submission_link TEXT"
      ];
      for (const sql of cols) {
        await db.exec(sql).catch(() => {});
      }
    }
  },
  {
    // Immutable decision trail for SME/CM plan reviews. mentor_weekly_plans only holds
    // the latest remark, so "who asked for what, when" lived nowhere before this table.
    name: "weekly_plan_reviews",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS weekly_plan_reviews (
          id VARCHAR(255) PRIMARY KEY,
          plan_id VARCHAR(255) NOT NULL,
          college_id VARCHAR(255),
          mentor_id VARCHAR(255),
          status VARCHAR(50) NOT NULL,
          remarks TEXT,
          actor_id VARCHAR(255),
          actor_name VARCHAR(255),
          actor_role VARCHAR(50),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_weekly_plan_reviews_plan ON weekly_plan_reviews(plan_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_weekly_plan_reviews_scope ON weekly_plan_reviews(college_id, mentor_id);
      `);
    }
  },
  {
    // Leave-driven Demo Reallocation: when a mentor's leave overlaps a scheduled
    // demo, the mentor proposes a new period which is RESERVED (pending) until the
    // L&D approves. Pending reservations block booking/reschedule of other
    // demos into the same (mentor, SME, date, slot). On approval, the demo_sessions
    // row is moved and the reservation is consumed.
    name: "demo_reallocation_requests",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS demo_reallocation_requests (
          id TEXT PRIMARY KEY,
          demo_session_id TEXT NOT NULL,
          leave_request_id TEXT,
          mentor_id TEXT NOT NULL,
          mentor_name TEXT,
          sme_id TEXT,
          sme_name TEXT,
          subject TEXT,
          stream TEXT,
          week INTEGER,
          original_date_str TEXT NOT NULL,
          original_time_slot TEXT NOT NULL,
          proposed_date_str TEXT NOT NULL,
          proposed_time_slot TEXT NOT NULL,
          reason TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          proposed_by TEXT,
          decided_by TEXT,
          decided_at TEXT,
          decision_notes TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `).catch(() => {});
      // request_kind separates L&D leave reallocations from mentor-initiated reschedules and
      // is read by the booking gates, so it is created with the table instead of being
      // ALTERed on every reschedule request.
      await db.exec("ALTER TABLE demo_reallocation_requests ADD COLUMN IF NOT EXISTS request_kind TEXT DEFAULT 'leave'").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_demo_realloc_status ON demo_reallocation_requests(status)").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_demo_realloc_session ON demo_reallocation_requests(demo_session_id)").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_demo_realloc_leave ON demo_reallocation_requests(leave_request_id)").catch(() => {});
    }
  },
  {
    name: "demo_session_makeup_link",
    run: async (db) => {
      await db.exec("ALTER TABLE demo_sessions ADD COLUMN IF NOT EXISTS makeup_of_session_id TEXT").catch(() => {});
      await db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_demo_sessions_makeup_source ON demo_sessions(makeup_of_session_id) WHERE makeup_of_session_id IS NOT NULL").catch(() => {});
    }
  },
  {
    name: "campus_audits_tables",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS campus_audits (
          id TEXT PRIMARY KEY,
          uid TEXT UNIQUE NOT NULL,
          college_id TEXT,
          campus TEXT NOT NULL,
          mentor_id TEXT,
          mentor_name TEXT NOT NULL,
          department TEXT,
          dept_name TEXT,
          subject TEXT NOT NULL,
          audit_date TEXT NOT NULL,
          auditor_name TEXT,
          auditor_role TEXT,
          
          -- Stage 2: Skill quality
          skill_criteria TEXT,
          skill_score INTEGER DEFAULT 0,
          tasks_assigned INTEGER DEFAULT 0,
          tasks_completed INTEGER DEFAULT 0,
          skill_proof_link TEXT,
          skill_remarks TEXT,
          
          -- Stage 3: Coursework delivery
          coursework_criteria TEXT,
          coursework_score INTEGER DEFAULT 0,
          coursework_remarks TEXT,
          
          -- Stage 4: Attendance integrity
          attendance_criteria TEXT,
          attendance_score INTEGER DEFAULT 0,
          below_75_count INTEGER DEFAULT 0,
          attendance_remarks TEXT,
          
          -- Peer Review Routing
          kam_id TEXT,
          kam_name TEXT,
          reviewer_college_id TEXT,
          reviewer_campus TEXT NOT NULL,
          reviewer_cm_name TEXT,
          peer_status TEXT NOT NULL DEFAULT 'Pending',
          peer_signoff_notes TEXT,
          peer_signed_by TEXT,
          peer_signed_at TEXT,
          
          overall_status TEXT NOT NULL DEFAULT 'In Progress',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);

      const indexes = [
        "CREATE INDEX IF NOT EXISTS idx_campus_audits_college ON campus_audits(college_id)",
        "CREATE INDEX IF NOT EXISTS idx_campus_audits_campus ON campus_audits(campus)",
        "CREATE INDEX IF NOT EXISTS idx_campus_audits_reviewer_campus ON campus_audits(reviewer_campus)",
        "CREATE INDEX IF NOT EXISTS idx_campus_audits_peer_status ON campus_audits(peer_status)"
      ];
      for (const idx of indexes) {
        await db.exec(idx).catch(() => {});
      }
    }
  },
  {
    name: "demo_evaluation_criteria",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS demo_evaluation_criteria (
          id TEXT PRIMARY KEY,
          department TEXT NOT NULL,
          label TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'checkbox',
          threshold REAL,
          scale REAL,
          is_active INTEGER DEFAULT 1,
          sort_order INTEGER DEFAULT 0,
          created_by TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT
        );
      `).catch(() => {});
      // is_system marks the four mandatory compliance checks as fixed; the CRUD route
      // reads it on every request, so it lives with the table rather than being ALTERed.
      await db.exec("ALTER TABLE demo_evaluation_criteria ADD COLUMN IF NOT EXISTS is_system INTEGER DEFAULT 0").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_demo_eval_criteria_dept ON demo_evaluation_criteria(department)").catch(() => {});
    }
  },
  {
    name: "student_mentor_feedback_table",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS student_mentor_feedback (
          id TEXT PRIMARY KEY,
          register_number TEXT NOT NULL,
          student_name TEXT,
          email TEXT,
          college_id TEXT,
          college_name TEXT,
          department TEXT,
          class_group TEXT,
          ape_q1_assessments TEXT,
          ape_q2_study_materials TEXT,
          ape_q2_missing_papers TEXT,
          ape_q3_hands_on_rating INTEGER,
          ape_q4_confidence_rating INTEGER,
          challenges_selected TEXT,
          challenges_detail TEXT,
          challenges_suggestions TEXT,
          nps_score INTEGER,
          nps_fu1_campus_satisfied TEXT,
          nps_fu2_classroom_satisfied TEXT,
          nps_fu3_skill_dev TEXT,
          nps_fu4_placement TEXT,
          nps_likes TEXT,
          nps_improve TEXT,
          mentor_ratings TEXT,
          full_payload TEXT,
          submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `).catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_mentor_fb_reg ON student_mentor_feedback(register_number)").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_mentor_fb_clg ON student_mentor_feedback(college_name)").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_mentor_fb_dept ON student_mentor_feedback(department)").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_mentor_fb_submitted ON student_mentor_feedback(submitted_at DESC)").catch(() => {});
    }
  },
  {
    // Monthly student sentiment survey. Kept apart from student_mentor_feedback, which
    // is a once-per-student external form: this one is answered again every month, so
    // the month is part of the identity and a re-submit edits instead of duplicating.
    name: "student_nps_responses_table",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS student_nps_responses (
          id TEXT PRIMARY KEY,
          month_key TEXT NOT NULL,
          student_id TEXT NOT NULL,
          student_name TEXT,
          college_id TEXT,
          college_name TEXT,
          department TEXT,
          class_group TEXT,
          score INTEGER NOT NULL,
          likes TEXT,
          improve TEXT,
          submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `).catch(() => {});
      await db.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_student_nps_month ON student_nps_responses(month_key, student_id)"
      ).catch(() => {});
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_student_nps_college_month ON student_nps_responses(college_id, month_key)"
      ).catch(() => {});
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_student_nps_month ON student_nps_responses(month_key DESC)"
      ).catch(() => {});
    }
  },
  {
    // Credential-stuffing guard for /api/login: failed attempts have to outlive the
    // isolate that saw them, so the counter lives in the database, not in memory.
    name: "login_attempts",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS login_attempts (
          id TEXT PRIMARY KEY,
          email_key TEXT NOT NULL,
          ip TEXT,
          success INTEGER NOT NULL DEFAULT 0,
          attempted_at TEXT NOT NULL
        );
      `).catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_login_attempts_email ON login_attempts (email_key, attempted_at)").catch(() => {});
      await db.exec("CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts (ip, attempted_at)").catch(() => {});
    }
  },
  {
    // ROLE_RENAME cam→cm: migrate legacy data tokens once. Runtime code still
    // accepts the legacy spellings as a fallback, so old clients keep working.
    name: "cm_role_rename_tokens",
    run: async (db) => {
      await db.exec("UPDATE users SET role = 'cm' WHERE role = 'cam'").catch(() => {});
      await db.exec("UPDATE handover_requests SET status = 'pending_cm' WHERE status = 'pending_cam'").catch(() => {});
      await db.exec("UPDATE handover_requests SET status = 'needs_cm_allocation' WHERE status = 'needs_cam_allocation'").catch(() => {});
      await db.exec("UPDATE student_interviews SET status = 'pending_cm_acceptance' WHERE status = 'pending_cam_acceptance'").catch(() => {});
    }
  },
  {
    // ROLE_RENAME allocator→L and D: migrate legacy data tokens once.
    name: "lnd_role_rename_tokens",
    run: async (db) => {
      await db.exec("UPDATE users SET role = 'L and D' WHERE role IN ('allocator', 'demo allocator', 'l and d', 'ld', 'lnd')").catch(() => {});
      await db.exec("UPDATE users SET email = 'lnd@zentra.edu' WHERE email = 'allocator@zentra.edu'").catch(() => {});
      await db.exec("UPDATE users SET reference_id = 'lnd_1' WHERE reference_id = 'allocator_1'").catch(() => {});
      await db.exec("UPDATE audit_logs SET actorRole = 'L and D' WHERE actorRole IN ('allocator', 'demo allocator', 'ld', 'lnd')").catch(() => {});
    }
  },
  {
    // Ensure student_attendance has extended columns (type, mode, attendanceTypeSub, coveredSubject)
    // so queries in /api/data never throw column does not exist on PostgreSQL or SQLite instances.
    name: "student_attendance_extended_columns",
    run: async (db) => {
      const stmts = [
        "ALTER TABLE student_attendance ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'Regular'",
        "ALTER TABLE student_attendance ADD COLUMN IF NOT EXISTS mode TEXT DEFAULT 'Offline'",
        "ALTER TABLE student_attendance ADD COLUMN IF NOT EXISTS attendancetypesub TEXT",
        "ALTER TABLE student_attendance ADD COLUMN IF NOT EXISTS coveredsubject TEXT"
      ];
      for (const sql of stmts) {
        await db.exec(sql).catch(async () => {
          // Fallback for SQLite which doesn't support IF NOT EXISTS in ADD COLUMN
          const colOnly = sql.replace(" IF NOT EXISTS", "");
          await db.exec(colOnly).catch(() => {});
        });
      }
    }
  },
  {
    // Columns that API routes write but that no DDL source declared. Kept as one
    // migration so a deploy converges the live schema before the first write hits.
    name: "schema_alignment_2026_10",
    run: async (db) => {
      const stmts = [
        "ALTER TABLE campus_issues ADD COLUMN IF NOT EXISTS desc_text TEXT",
        "ALTER TABLE campus_issues ADD COLUMN IF NOT EXISTS notes TEXT",
        "ALTER TABLE kam_tasks ADD COLUMN IF NOT EXISTS assigned_cam_id VARCHAR(255)",
        "ALTER TABLE kam_tasks ADD COLUMN IF NOT EXISTS description TEXT",
        "ALTER TABLE sme_users ADD COLUMN IF NOT EXISTS department VARCHAR(255)",
        "ALTER TABLE student_fees ADD COLUMN IF NOT EXISTS payment_proof TEXT",
        "ALTER TABLE subjects ADD COLUMN IF NOT EXISTS shift VARCHAR(50) DEFAULT 'general'",
        "ALTER TABLE demo_sessions ADD COLUMN IF NOT EXISTS checklist TEXT",
        "ALTER TABLE interview_evaluations ADD COLUMN IF NOT EXISTS actual_start_time TEXT",
        "ALTER TABLE interview_evaluations ADD COLUMN IF NOT EXISTS actual_end_time TEXT",
        "ALTER TABLE interview_evaluations ADD COLUMN IF NOT EXISTS actual_duration_minutes INTEGER",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS actual_start_time TEXT",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS actual_end_time TEXT",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS actual_duration_minutes INTEGER",
        "ALTER TABLE student_attendance ADD COLUMN IF NOT EXISTS coveredsubject TEXT"
      ];
      for (const sql of stmts) {
        await db.exec(sql).catch((err: any) => {
          console.warn(`[migrations] ${sql.slice(0, 70)}... failed:`, err?.message);
        });
      }

      if (!(db as any).isPostgres) return;

      // An older build wrote campus_issues."desc"; fold any surviving rows into desc_text.
      await db.exec(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'campus_issues' AND column_name = 'desc'
          ) THEN
            EXECUTE 'UPDATE campus_issues SET desc_text = COALESCE(desc_text, "desc") WHERE desc_text IS NULL';
          END IF;
        END $$;
      `).catch(() => {});

      // Deleting a slot must not delete its attendance history. The FK is rebuilt only
      // while it still cascades — ADD CONSTRAINT validates the whole table, so it must
      // not run on every cold start.
      const needsFix = await db.get(`
        SELECT 1 AS needs_fix
        WHERE EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'student_attendance'
            AND column_name = 'slotid' AND is_nullable = 'NO'
        )
        OR NOT EXISTS (
          SELECT 1 FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
          JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE n.nspname = 'public' AND t.relname = 'student_attendance'
            AND c.conname = 'student_attendance_slotid_fkey' AND c.confdeltype = 'n'
        )
      `).catch(() => null);

      if (needsFix) {
        await db.exec("ALTER TABLE student_attendance ALTER COLUMN slotid DROP NOT NULL;").catch(() => {});
        await db.exec("ALTER TABLE student_attendance DROP CONSTRAINT IF EXISTS student_attendance_slotid_fkey;").catch(() => {});
        await db.exec("ALTER TABLE student_attendance ADD CONSTRAINT student_attendance_slotid_fkey FOREIGN KEY (slotid) REFERENCES slots(id) ON DELETE SET NULL;").catch(() => {});
      }
    }
  },
  {
    name: "handover_requests_target_staff_fk_drop",
    run: async (db) => {
      // targetStaffId holds routing tokens ("cm_approval") alongside real mentor ids,
      // so a mentors(id) FK can never hold for every row. The POST handler used to
      // drop this constraint from the request path on an FK violation; do it once at
      // startup instead.
      await db.exec("ALTER TABLE handover_requests DROP CONSTRAINT IF EXISTS handover_requests_targetstaffid_fkey").catch(() => {});
    }
  },
  {
    name: "weekly_academic_tasks_task_date",
    run: async (db) => {
      // Was issued as raw DDL inside every assign_weekly_task request.
      await db.exec("ALTER TABLE weekly_academic_tasks ADD COLUMN IF NOT EXISTS task_date TEXT").catch(() => {});
    }
  },
  {
    name: "interview_actual_time_columns",
    run: async (db) => {
      // Were issued as six ALTER TABLEs inside every interview evaluation request.
      for (const stmt of [
        "ALTER TABLE interview_evaluations ADD COLUMN IF NOT EXISTS actual_start_time TEXT",
        "ALTER TABLE interview_evaluations ADD COLUMN IF NOT EXISTS actual_end_time TEXT",
        "ALTER TABLE interview_evaluations ADD COLUMN IF NOT EXISTS actual_duration_minutes INTEGER",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS actual_start_time TEXT",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS actual_end_time TEXT",
        "ALTER TABLE student_interview_slots ADD COLUMN IF NOT EXISTS actual_duration_minutes INTEGER",
      ]) {
        await db.exec(stmt).catch(() => {});
      }
    }
  },
  {
    name: "student_nps_mentor_score_column",
    run: async (db) => {
      await db.exec("ALTER TABLE student_nps_responses ADD COLUMN IF NOT EXISTS mentor_score INTEGER").catch(() => {});
      await db.exec("ALTER TABLE student_nps_responses ADD COLUMN IF NOT EXISTS mentor_name TEXT").catch(() => {});
    }
  },
  {
    name: "sme_evaluators_table",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS sme_evaluators (
          id VARCHAR(255) PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          email VARCHAR(255) NOT NULL,
          phone VARCHAR(100),
          subject VARCHAR(255),
          department VARCHAR(255),
          experience_years INTEGER DEFAULT 0,
          status VARCHAR(50) NOT NULL DEFAULT 'approved_sme',
          sme_approved_by VARCHAR(255),
          sme_approved_at VARCHAR(100),
          admin_approved_by VARCHAR(255),
          admin_approved_at VARCHAR(100),
          rejection_reason TEXT,
          created_by VARCHAR(255),
          created_at VARCHAR(100) DEFAULT CURRENT_TIMESTAMP,
          updated_at VARCHAR(100) DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_sme_evaluators_status ON sme_evaluators(status);
        CREATE INDEX IF NOT EXISTS idx_sme_evaluators_email ON sme_evaluators(email);
      `).catch(() => {});
    }
  },
  {
    // Cross-instance realtime ledger (lib/realtimeServer polls it). Was referenced by
    // lib/notifications but never created by any migration.
    name: "event_outbox_table",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS event_outbox (
          event_id TEXT PRIMARY KEY,
          domain TEXT,
          action TEXT,
          college_id TEXT,
          target_user_ids JSONB,
          target_roles JSONB,
          origin_tab_id TEXT,
          payload JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_event_outbox_created ON event_outbox (created_at);
      `).catch((err: any) => console.warn("[migrations] event_outbox_table:", err?.message || err));
    }
  },
  {
    // The room clash index ignored the campus, so "Room 101 / Mon / 9:00" at one college
    // blocked the same room name at every other college. The replacement is strictly
    // looser (adds college_id), so it can always be built from the existing rows.
    // Both statements run as one implicit transaction.
    name: "slots_room_index_per_college",
    run: async (db) => {
      await db.exec(`
        DROP INDEX IF EXISTS idx_slots_room_day_time_shift;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_slots_room_day_time_shift_college ON slots (college_id, LOWER(location), day, time, shift);
      `);
    }
  },
  {
    // One ledger row per approved request: double approvals used to double-count covers.
    // Skipped (with a warning) if historical duplicates exist, so startup never fails.
    name: "approved_handovers_unique_request",
    run: async (db) => {
      const dupes = await db.get(
        "SELECT COUNT(*) AS n FROM (SELECT requestId FROM approved_handovers WHERE requestId IS NOT NULL GROUP BY requestId HAVING COUNT(*) > 1) d"
      ).catch(() => null);
      if (Number(dupes?.n || 0) > 0) {
        console.warn(`[migrations] approved_handovers has ${dupes.n} duplicated requestId value(s); unique index not created. Clean them up and re-run.`);
        throw new Error("approved_handovers duplicates present");
      }
      await db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_approved_handovers_request_unique ON approved_handovers (requestId) WHERE requestId IS NOT NULL;");
    }
  },
  {
    // Indexes for the hot read paths found in the latency audit.
    name: "latency_indexes_2026_11",
    run: async (db) => {
      await db.exec(`
        CREATE INDEX IF NOT EXISTS idx_notifications_user_lower_created ON notifications (LOWER(user_id), created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_student_attendance_markedby_date ON student_attendance (markedBy, dateStr);
        CREATE INDEX IF NOT EXISTS idx_approved_handovers_cover_date ON approved_handovers (coverStaffId, dateStr);
        CREATE INDEX IF NOT EXISTS idx_handover_requests_slot_date ON handover_requests (slotId, dateStr);
      `).catch((err: any) => console.warn("[migrations] latency_indexes_2026_11:", err?.message || err));
    }
  },
  {
    // Latency audit #6/#7: the dashboard bundle filters on LOWER(TRIM(col)) and
    // on tracker/task columns that had no index, so those slices scanned whole
    // tables on every refresh. Each index is created on its own so one missing
    // table/column cannot block the rest.
    name: "latency_indexes_2026_11_b",
    run: async (db) => {
      const stmts = [
        "CREATE INDEX IF NOT EXISTS idx_students_college_norm ON students (LOWER(TRIM(college_id)))",
        "CREATE INDEX IF NOT EXISTS idx_mentors_college_norm ON mentors (LOWER(TRIM(college_id)))",
        "CREATE INDEX IF NOT EXISTS idx_mentors_group_norm ON mentors (LOWER(TRIM(mentor_group)))",
        "CREATE INDEX IF NOT EXISTS idx_cma_college_norm ON class_mentor_assignments (LOWER(TRIM(college_id)))",
        "CREATE INDEX IF NOT EXISTS idx_leave_requests_class_norm ON leave_requests (LOWER(TRIM(classGroup)))",
        "CREATE INDEX IF NOT EXISTS idx_academic_tracker_college_date ON academic_tracker (college_id, date DESC)",
        "CREATE INDEX IF NOT EXISTS idx_weekly_academic_tasks_mentor ON weekly_academic_tasks (mentor_id)",
        "CREATE INDEX IF NOT EXISTS idx_weekly_academic_tasks_class ON weekly_academic_tasks (class_group)",
        "CREATE INDEX IF NOT EXISTS idx_weekly_tasks_mentor ON weekly_tasks (mentor_id)",
        "CREATE INDEX IF NOT EXISTS idx_weekly_tasks_class ON weekly_tasks (class_group)",
        "CREATE INDEX IF NOT EXISTS idx_student_tracker_student ON student_tracker (student_id, updated_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_student_tracker_graded ON student_tracker (graded_by)",
        "CREATE INDEX IF NOT EXISTS idx_sat_graded ON student_academic_tracker (graded_by)",
        "CREATE INDEX IF NOT EXISTS idx_handover_requests_requestor ON handover_requests (requestorId, timestamp DESC)",
        "CREATE INDEX IF NOT EXISTS idx_handover_requests_target ON handover_requests (targetStaffId, timestamp DESC)",
        "CREATE INDEX IF NOT EXISTS idx_demo_sessions_mentor ON demo_sessions (mentorId, created_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_demo_sessions_sme ON demo_sessions (smeId, created_at DESC)"
      ];
      for (const sql of stmts) {
        await db.exec(sql).catch((err: any) => console.warn("[migrations] latency_indexes_2026_11_b:", sql, err?.message || err));
      }
    }
  },
  {
    name: "student_od_approval_flow",
    run: async (db) => {
      const columns = [
        "start_date", "end_date", "college_id", "mentor_id",
        "mentor_approved_by", "mentor_approved_at", "cm_approved_by", "cm_approved_at", "rejection_reason"
      ];
      if ((db as any).isPostgres) {
        await db.exec(`ALTER TABLE leave_requests ${columns.map((name) => `ADD COLUMN IF NOT EXISTS ${name} TEXT`).join(", ")};`);
      } else {
        for (const name of columns) {
          await db.exec(`ALTER TABLE leave_requests ADD COLUMN ${name} TEXT`).catch(() => {});
        }
      }
      await db.exec("UPDATE leave_requests SET start_date = COALESCE(start_date, dateStr), end_date = COALESCE(end_date, dateStr)");
      await db.exec("UPDATE leave_requests SET status = 'pending_mentor' WHERE UPPER(TRIM(type)) = 'OD' AND LOWER(TRIM(status)) IN ('pending', 'pending_cm', 'pending_cam')");
      await db.exec("CREATE INDEX IF NOT EXISTS idx_student_od_student_dates ON leave_requests (studentId, start_date, end_date, status)");
    }
  },
  {
    name: "mentor_plans_and_clearances_submission_link",
    run: async (db) => {
      await db.exec(`
        ALTER TABLE mentor_weekly_plans ADD COLUMN IF NOT EXISTS submission_link TEXT;
        ALTER TABLE mentor_skill_clearances ADD COLUMN IF NOT EXISTS submission_link TEXT;
      `).catch(async () => {
        await db.exec("ALTER TABLE mentor_weekly_plans ADD COLUMN submission_link TEXT").catch(() => {});
        await db.exec("ALTER TABLE mentor_skill_clearances ADD COLUMN submission_link TEXT").catch(() => {});
      });
    }
  },
  {
    name: "student_concerns_log_table",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS student_concerns_log (
          id VARCHAR(100) PRIMARY KEY,
          college_id VARCHAR(100) NOT NULL,
          mentor_id VARCHAR(100) NOT NULL,
          mentor_name VARCHAR(255) NOT NULL,
          student_id VARCHAR(100) NOT NULL,
          student_name VARCHAR(255) NOT NULL,
          student_reg_no VARCHAR(100),
          department VARCHAR(100),
          class_group VARCHAR(100),
          subject VARCHAR(255),
          category VARCHAR(50) NOT NULL,
          title VARCHAR(255) NOT NULL,
          details TEXT,
          metrics_json TEXT,
          status VARCHAR(50) DEFAULT 'active',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_scl_college ON student_concerns_log(college_id);
        CREATE INDEX IF NOT EXISTS idx_scl_student ON student_concerns_log(student_id);
        CREATE INDEX IF NOT EXISTS idx_scl_mentor ON student_concerns_log(mentor_id);
        CREATE INDEX IF NOT EXISTS idx_scl_category ON student_concerns_log(category);
      `).catch((err: any) => console.warn("[migrations] student_concerns_log_table:", err?.message || err));
    }
  },
  {
    name: "mentor_concerns_log_table",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS mentor_concerns_log (
          id VARCHAR(100) PRIMARY KEY,
          college_id VARCHAR(100) NOT NULL,
          mentor_id VARCHAR(100) NOT NULL,
          mentor_name VARCHAR(255) NOT NULL,
          logged_by_id VARCHAR(100) NOT NULL,
          logged_by_name VARCHAR(255) NOT NULL,
          logged_by_role VARCHAR(50) NOT NULL DEFAULT 'cm',
          category VARCHAR(50) NOT NULL,
          severity VARCHAR(50) NOT NULL DEFAULT 'medium',
          title VARCHAR(255) NOT NULL,
          details TEXT,
          action_required TEXT,
          resolution_notes TEXT,
          status VARCHAR(50) DEFAULT 'open',
          target_date VARCHAR(50),
          resolved_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_mcl_college ON mentor_concerns_log(college_id);
        CREATE INDEX IF NOT EXISTS idx_mcl_mentor ON mentor_concerns_log(mentor_id);
        CREATE INDEX IF NOT EXISTS idx_mcl_status ON mentor_concerns_log(status);
        CREATE INDEX IF NOT EXISTS idx_mcl_category ON mentor_concerns_log(category);
      `).catch((err: any) => console.warn("[migrations] mentor_concerns_log_table:", err?.message || err));
    }
  },
  {
    name: "course_constant_meet_link_and_missed_demos",
    run: async (db) => {
      await db.exec(`
        ALTER TABLE courses ADD COLUMN IF NOT EXISTS google_meet_link TEXT;
        ALTER TABLE demo_sessions ADD COLUMN IF NOT EXISTS meet_link TEXT;
        ALTER TABLE demo_sessions ADD COLUMN IF NOT EXISTS missed_notified_at TEXT;
      `).catch(async () => {
        await db.exec("ALTER TABLE courses ADD COLUMN google_meet_link TEXT").catch(() => {});
        await db.exec("ALTER TABLE demo_sessions ADD COLUMN meet_link TEXT").catch(() => {});
        await db.exec("ALTER TABLE demo_sessions ADD COLUMN missed_notified_at TEXT").catch(() => {});
      });

      // Seed default demo_rules if empty so SME target displays reliably
      const existingRules = await db.get("SELECT COUNT(*) as count FROM demo_rules").catch(() => null);
      if (existingRules && parseInt(String(existingRules.count || 0), 10) === 0) {
        await db.run(
          `INSERT INTO demo_rules (id, subject, week, target, created_at)
           VALUES ('dr_default_cs', 'CS', 1, 10, CURRENT_TIMESTAMP)`
        ).catch(() => {});
      }
    }
  },
  {
    name: "campus_daily_configs_is_holiday_column",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db.exec(`
          ALTER TABLE campus_daily_configs ADD COLUMN IF NOT EXISTS is_holiday INTEGER DEFAULT 0;
        `).catch((err: any) => console.warn("[migrations] campus_daily_configs_is_holiday:", err?.message || err));
      } else {
        await db.exec("ALTER TABLE campus_daily_configs ADD COLUMN is_holiday INTEGER DEFAULT 0;").catch(() => {});
      }
    }
  },
  {
    name: "courses_and_departments_batch_incharge_columns",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db.exec(`
          ALTER TABLE courses ADD COLUMN IF NOT EXISTS incharge_mentor_id TEXT;
          ALTER TABLE courses ADD COLUMN IF NOT EXISTS incharge_mentor_name TEXT;
          ALTER TABLE departments ADD COLUMN IF NOT EXISTS incharge_mentor_id TEXT;
          ALTER TABLE departments ADD COLUMN IF NOT EXISTS incharge_mentor_name TEXT;
          ALTER TABLE courses ALTER COLUMN incharge_mentor_id TYPE TEXT;
          ALTER TABLE courses ALTER COLUMN incharge_mentor_name TYPE TEXT;
          ALTER TABLE departments ALTER COLUMN incharge_mentor_id TYPE TEXT;
          ALTER TABLE departments ALTER COLUMN incharge_mentor_name TYPE TEXT;
        `).catch((err: any) => console.warn("[migrations] batch_incharge_columns:", err?.message || err));
      } else {
        await db.exec("ALTER TABLE courses ADD COLUMN incharge_mentor_id TEXT;").catch(() => {});
        await db.exec("ALTER TABLE courses ADD COLUMN incharge_mentor_name TEXT;").catch(() => {});
        await db.exec("ALTER TABLE departments ADD COLUMN incharge_mentor_id TEXT;").catch(() => {});
        await db.exec("ALTER TABLE departments ADD COLUMN incharge_mentor_name TEXT;").catch(() => {});
      }
    }
  },
  {
    name: "demo_eval_criteria_mentor_cert_v1",
    run: async (db) => {
      const existingDepts = await db.all(
        "SELECT DISTINCT department FROM demo_evaluation_criteria"
      ).catch(() => []);
      for (const row of existingDepts || []) {
        const dept = String(row?.department || "").trim();
        if (!dept) continue;
        const already = await db.get(
          "SELECT id FROM demo_evaluation_criteria WHERE department = ? AND LOWER(TRIM(label)) = 'mentor certification program' LIMIT 1",
          [dept]
        ).catch(() => null);
        if (!already) {
          const maxRow = await db.get(
            'SELECT COALESCE(MAX(sort_order), 3) AS "maxOrder" FROM demo_evaluation_criteria WHERE department = ?',
            [dept]
          ).catch(() => null);
          const nextOrder = Math.max(4, Number(maxRow?.maxOrder ?? 3) + 1);
          const deptHex = Buffer.from(dept).toString("hex").slice(0, 24);
          const id = `dec_cert_${deptHex}`;
          await db.run(
            `INSERT INTO demo_evaluation_criteria (id, department, label, type, threshold, scale, is_system, is_active, sort_order, created_by)
             VALUES (?, ?, 'Mentor certification program', 'checkbox', NULL, NULL, 1, 1, ?, 'system-seed')
             ON CONFLICT (id) DO NOTHING`,
            [id, dept, nextOrder]
          ).catch(() => {});
        }
      }
    }
  },
  {
    name: "demo_sessions_score_breakdown_column",
    run: async (db) => {
      await db.exec("ALTER TABLE demo_sessions ADD COLUMN IF NOT EXISTS score_breakdown TEXT").catch(async () => {
        await db.exec("ALTER TABLE demo_sessions ADD COLUMN score_breakdown TEXT").catch(() => {});
      });
    }
  },
  {
    name: "sme_leaves_table",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS sme_leaves (
          id VARCHAR(255) PRIMARY KEY,
          sme_id VARCHAR(255) NOT NULL,
          sme_name VARCHAR(255) NOT NULL,
          leave_type VARCHAR(100) NOT NULL DEFAULT 'Personal Leave',
          start_date VARCHAR(50) NOT NULL,
          end_date VARCHAR(50) NOT NULL,
          reason TEXT,
          status VARCHAR(50) NOT NULL DEFAULT 'approved',
          notified_mentor_count INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_sme_leaves_sme_dates ON sme_leaves(sme_id, start_date, end_date, status);
      `).catch(async () => {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS sme_leaves (
            id TEXT PRIMARY KEY,
            sme_id TEXT NOT NULL,
            sme_name TEXT NOT NULL,
            leave_type TEXT NOT NULL DEFAULT 'Personal Leave',
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            reason TEXT,
            status TEXT NOT NULL DEFAULT 'approved',
            notified_mentor_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
          );
        `).catch(() => {});
        await db.exec("CREATE INDEX IF NOT EXISTS idx_sme_leaves_sme_dates ON sme_leaves(sme_id, start_date, end_date, status);").catch(() => {});
      });
    }
  },
  {
    name: "student_od_approval_flow",
    run: async (db) => {
      const stmts = [
        "ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS start_date VARCHAR(50)",
        "ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS end_date VARCHAR(50)",
        "ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS college_id VARCHAR(255)",
        "ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS mentor_id VARCHAR(255)",
      ];
      for (const sql of stmts) {
        await db.exec(sql).catch((err: any) => {
          console.warn(`[migrations] ${sql.slice(0, 60)}... failed:`, err?.message);
        });
      }
    }
  },
  {
    name: "device_signature_and_authorization_tables",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS user_authorized_devices (
          id VARCHAR(128) PRIMARY KEY,
          user_id VARCHAR(128) NOT NULL,
          device_type VARCHAR(32) NOT NULL,
          device_signature VARCHAR(128) NOT NULL,
          device_name VARCHAR(255) NOT NULL,
          ip_address VARCHAR(64),
          first_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          last_used_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          revoked_at TIMESTAMPTZ,
          revoked_by VARCHAR(128)
        );
        CREATE INDEX IF NOT EXISTS idx_user_auth_devices_user_type ON user_authorized_devices(user_id, device_type, is_active);
        CREATE INDEX IF NOT EXISTS idx_user_auth_devices_sig ON user_authorized_devices(device_signature);

        CREATE TABLE IF NOT EXISTS device_security_logs (
          id VARCHAR(128) PRIMARY KEY,
          user_id VARCHAR(128) NOT NULL,
          attempted_type VARCHAR(32) NOT NULL,
          device_signature VARCHAR(128) NOT NULL,
          device_name VARCHAR(255) NOT NULL,
          ip_address VARCHAR(64),
          active_conflict_device VARCHAR(255),
          status VARCHAR(32) NOT NULL DEFAULT 'blocked',
          timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_device_sec_logs_user ON device_security_logs(user_id, timestamp DESC);

        CREATE TABLE IF NOT EXISTS device_reset_requests (
          id VARCHAR(128) PRIMARY KEY,
          user_id VARCHAR(128) NOT NULL,
          user_name VARCHAR(255) NOT NULL,
          user_email VARCHAR(255) NOT NULL,
          user_role VARCHAR(64) NOT NULL,
          college_id VARCHAR(128),
          device_type VARCHAR(32) NOT NULL,
          reason TEXT,
          status VARCHAR(32) NOT NULL DEFAULT 'pending',
          created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          resolved_at TIMESTAMPTZ,
          resolved_by VARCHAR(128)
        );
        CREATE INDEX IF NOT EXISTS idx_device_reset_status ON device_reset_requests(status, created_at DESC);

        ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(255);
        ALTER TABLE notifications ADD COLUMN IF NOT EXISTS payload TEXT;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_user_dedupe ON notifications(LOWER(user_id), dedupe_key) WHERE dedupe_key IS NOT NULL;
      `).catch((err: any) => console.warn("[migrations] device_signature_and_authorization_tables error:", err?.message || err));
    }
  },
  {
    name: "demo_reminder_tracking",
    run: async (db) => {
      await db.exec(`
        ALTER TABLE demo_sessions ADD COLUMN IF NOT EXISTS reminder_5m_sent_at TEXT;
      `).catch((err: any) => console.warn("[migrations] demo_reminder_tracking error:", err?.message || err));
    }
  },
  {
    name: "semester_date_configurations",
    run: async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS semester_date_configs (
          id VARCHAR(255) PRIMARY KEY,
          college_id VARCHAR(255) NOT NULL,
          course_id VARCHAR(255) NOT NULL,
          semester INTEGER NOT NULL,
          academic_year VARCHAR(20) NOT NULL,
          start_date DATE NOT NULL,
          end_date DATE NOT NULL,
          updated_by VARCHAR(255),
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT semester_date_configs_semester_range CHECK (semester BETWEEN 1 AND 8),
          CONSTRAINT semester_date_configs_dates_order CHECK (end_date >= start_date),
          CONSTRAINT semester_date_configs_scope_unique UNIQUE (college_id, course_id, semester, academic_year)
        );
        CREATE INDEX IF NOT EXISTS idx_semester_date_configs_scope
          ON semester_date_configs (college_id, course_id, academic_year, semester);
      `);
    }
  },
  {
    name: "slots_mentor_and_room_index_semester_scoped",
    run: async (db) => {
      await db.exec(`
        DROP INDEX IF EXISTS idx_slots_mentor_day_time_shift;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_slots_mentor_day_time_shift_sem ON slots (mentorid, day, "time", shift, COALESCE(semester, ''));
        DROP INDEX IF EXISTS idx_slots_room_day_time_shift_college;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_slots_room_day_time_shift_college_sem ON slots (college_id, LOWER(location), day, "time", shift, COALESCE(semester, ''));
      `).catch((err: any) => console.warn("[migrations] slots_mentor_and_room_index_semester_scoped error:", err?.message || err));
    }
  },
  {
    name: "semester_date_configs_10_and_promotion_history",
    run: async (db) => {
      await db.exec(`
        ALTER TABLE semester_date_configs DROP CONSTRAINT IF EXISTS semester_date_configs_semester_range;
        ALTER TABLE semester_date_configs ADD CONSTRAINT semester_date_configs_semester_range CHECK (semester BETWEEN 1 AND 10);
      `).catch((err: any) => console.warn("[migrations] semester_date_configs range update:", err?.message || err));

      await db.exec(`
        CREATE TABLE IF NOT EXISTS student_semester_history (
          id VARCHAR(255) PRIMARY KEY,
          student_id VARCHAR(255) NOT NULL,
          college_id VARCHAR(255) NOT NULL,
          course_id VARCHAR(255),
          from_semester VARCHAR(64) NOT NULL,
          to_semester VARCHAR(64) NOT NULL,
          from_class_group VARCHAR(255),
          to_class_group VARCHAR(255),
          academic_year VARCHAR(32),
          outcome VARCHAR(32) NOT NULL DEFAULT 'promoted',
          promoted_by VARCHAR(255),
          promoted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_student_sem_history_student ON student_semester_history (student_id);
        CREATE INDEX IF NOT EXISTS idx_student_sem_history_college ON student_semester_history (college_id, promoted_at DESC);
      `).catch((err: any) => console.warn("[migrations] student_semester_history create:", err?.message || err));
    }
  },
  {
    // Structured department for a campus day configuration (CM-workspace C-F11).
    // Purely additive: rows written before this column exists keep working through
    // the legacy "[Dept: X]" note prefix, which is still written alongside it.
    name: "campus_daily_configs_department",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db
          .exec(`ALTER TABLE campus_daily_configs ADD COLUMN IF NOT EXISTS department VARCHAR(255)`)
          .catch((err: any) => console.warn("[migrations] campus_daily_configs.department:", err?.message || err));
      } else {
        // SQLite has no ADD COLUMN IF NOT EXISTS — a replay throws "duplicate column" and is swallowed.
        await db
          .exec(`ALTER TABLE campus_daily_configs ADD COLUMN department VARCHAR(255)`)
          .catch(() => {});
      }
    }
  },
  {
    // The exam popup's per-row subject-type picker (ACADEMIC/SKILL/LAB/GENERAL)
    // was sent to /api/exams and silently dropped, so overrides reverted to the
    // catalog-derived value on reload. Persist it; rows predating the column
    // keep the ACADEMIC default the UI already falls back to.
    name: "exam_schedules_subject_type",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db
          .exec(`ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS subject_type VARCHAR(32) DEFAULT 'ACADEMIC'`)
          .catch((err: any) => console.warn("[migrations] exam_schedules.subject_type:", err?.message || err));
      } else {
        await db
          .exec(`ALTER TABLE exam_schedules ADD COLUMN subject_type VARCHAR(32) DEFAULT 'ACADEMIC'`)
          .catch(() => {});
      }
    }
  },
  {
    name: "weekly_tasks_date_range",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db.exec("ALTER TABLE weekly_tasks ADD COLUMN IF NOT EXISTS date_from TEXT").catch(() => {});
        await db.exec("ALTER TABLE weekly_tasks ADD COLUMN IF NOT EXISTS date_to TEXT").catch(() => {});
      } else {
        await db.exec("ALTER TABLE weekly_tasks ADD COLUMN date_from TEXT").catch(() => {});
        await db.exec("ALTER TABLE weekly_tasks ADD COLUMN date_to TEXT").catch(() => {});
      }
    }
  },
  {
    name: "skill_assessments_table",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS skill_assessments (
            id VARCHAR(255) PRIMARY KEY,
            college_id VARCHAR(255) NOT NULL,
            student_id VARCHAR(255) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
            student_name VARCHAR(255),
            student_email VARCHAR(255),
            roll_number VARCHAR(255),
            class_group VARCHAR(255) NOT NULL,
            department VARCHAR(255) NOT NULL,
            semester VARCHAR(100),
            section VARCHAR(50),
            subject VARCHAR(255) NOT NULL,
            week_number INTEGER,
            test_name VARCHAR(255) NOT NULL,
            test_start_date VARCHAR(32),
            test_link TEXT,
            candidate_score NUMERIC,
            graded_by VARCHAR(255),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (student_id, class_group, subject, test_name)
          )
        `);
        await db.exec("CREATE INDEX IF NOT EXISTS idx_skill_assessments_scope ON skill_assessments (college_id, department, semester, subject)").catch(() => {});
        await db.exec("CREATE INDEX IF NOT EXISTS idx_skill_assessments_student ON skill_assessments (student_id)").catch(() => {});
      } else {
        await db.exec(`
          CREATE TABLE IF NOT EXISTS skill_assessments (
            id TEXT PRIMARY KEY,
            college_id TEXT NOT NULL,
            student_id TEXT NOT NULL,
            student_name TEXT,
            student_email TEXT,
            roll_number TEXT,
            class_group TEXT NOT NULL,
            department TEXT NOT NULL,
            semester TEXT,
            section TEXT,
            subject TEXT NOT NULL,
            week_number INTEGER,
            test_name TEXT NOT NULL,
            test_start_date TEXT,
            test_link TEXT,
            candidate_score REAL,
            graded_by TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (student_id, class_group, subject, test_name)
          )
        `);
      }
    }
  },
  {
    name: "colleges_day_order_settings",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db
          .exec(`ALTER TABLE colleges ADD COLUMN IF NOT EXISTS day_order_settings TEXT`)
          .catch((err: any) => console.warn("[migrations] colleges.day_order_settings:", err?.message || err));
      } else {
        await db
          .exec(`ALTER TABLE colleges ADD COLUMN day_order_settings TEXT`)
          .catch(() => {});
      }
    }
  },
  {
    name: "colleges_pay_link",
    run: async (db) => {
      const isPg = (db as any).isPostgres;
      if (isPg) {
        await db
          .exec(`ALTER TABLE colleges ADD COLUMN IF NOT EXISTS pay_link TEXT`)
          .catch((err: any) => console.warn("[migrations] colleges.pay_link:", err?.message || err));
      } else {
        await db
          .exec(`ALTER TABLE colleges ADD COLUMN pay_link TEXT`)
          .catch(() => {});
      }
    }
  }
];

const completed = new Set<string>();
const inFlight = new Map<string, Promise<void>>();
let appliedNames: Promise<Set<string>> | null = null;

/**
 * Migrations live outside a request, so a new server instance must know which
 * ones already ran. Without this ledger every cold start replayed all of them.
 * (Not `schema_migrations` — that name is taken by the legacy SQLite version table.)
 */
function loadAppliedNames(db: PostgresDbAdapter): Promise<Set<string>> {
  if (!appliedNames) {
    appliedNames = (async () => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS applied_migrations (
          name VARCHAR(255) PRIMARY KEY,
          applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `).catch(() => {});
      const rows = await db.all("SELECT name FROM applied_migrations").catch(() => []);
      return new Set<string>(rows.map((row: any) => String(row.name)));
    })();
  }
  return appliedNames;
}

/** Runs one named migration once per deployment; safe to call on every request. */
export async function ensureMigration(name: string): Promise<void> {
  const migration = migrations.find(m => m.name === name);
  if (!migration) throw new Error(`Unknown migration: ${name}`);
  if (completed.has(name)) return;
  const existing = inFlight.get(name);
  if (existing) return existing;

  const p = (async () => {
    const db = await getDb();
    const applied = await loadAppliedNames(db);
    if (applied.has(name)) {
      completed.add(name);
      return;
    }
    await migration.run(db);
    await db
      .run("INSERT INTO applied_migrations (name) VALUES (?) ON CONFLICT (name) DO NOTHING", [name])
      .catch((err: any) => {
        console.warn(`[migrations] could not record ${name}:`, err?.message || err);
      });
    applied.add(name);
    completed.add(name);
  })().finally(() => {
    inFlight.delete(name); // allow retry if it rejected
  });
  inFlight.set(name, p);
  return p;
}

/**
 * Applies every pending migration. Called once per server start from
 * instrumentation.ts so a deploy converges the database without a manual step.
 * Index builds are deliberately not part of this list (see scripts/performance-indexes.sql):
 * they take table locks and belong in a quiet window, not in a cold start.
 */
export async function runStartupMigrations(): Promise<void> {
  for (const m of migrations) {
    try {
      await ensureMigration(m.name);
    } catch (err: any) {
      console.warn(`[migrations] ${m.name} failed:`, err?.message || err);
    }
  }
}
