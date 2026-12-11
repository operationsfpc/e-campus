/**
 * Subject-Group scoping utilities for Subject Matter Experts (SMEs).
 *
 * Ensures every SME workspace surface (Weekly Teaching Plans, Skill Approvals,
 * Task Assignment, L&D Demos) displays only mentors, subjects, and plans
 * belonging to that SME's assigned subject group(s).
 */

export interface SmeScopeInput {
  sme: {
    id?: string | null;
    name?: string | null;
    subject?: string | null;
    department?: string | null;
    head_subject_group?: string | null;
    mentor_group?: string | null;
  } | null | undefined;
  subjectGroups?: Array<{
    id?: string | null;
    name?: string | null;
    lead_sme_id?: string | null;
  }>;
  mentors?: Array<{
    id?: string | null;
    name?: string | null;
    department?: string | null;
    subjects?: string | null;
    mentor_group?: string | null;
    subject_group?: string | null;
    status?: string | null;
  }>;
  subjectsCatalog?: Array<{
    name?: string | null;
    department?: string | null;
    mentor_group?: string | null;
    subject_group?: string | null;
  }>;
}

export interface ResolvedSmeScope {
  hasScope: boolean;
  /** Primary display label for this SME's group/domain */
  label: string;
  /** Canonical & normalized group tags (e.g. "computer science", "technical") */
  groupTags: Set<string>;
  /** Tokens directly listed on SME profile (`sme.subject`, etc.) */
  directSubjectTokens: Set<string>;
  /** Normalized subject names belonging to the SME's group(s) */
  allowedSubjectNames: Set<string>;
  /** Active mentor IDs mapped to this SME's group/subjects */
  allowedMentorIds: Set<string>;
  /** Catalog map: normalized subject name -> normalized non-generic group name */
  subjectToGroupMap: Map<string, string>;
}

const GENERIC_TOKENS = new Set([
  "",
  "all",
  "general",
  "general sme",
  "general subject",
  "faculty",
  "n/a",
  "na",
  "none",
  "-"
]);

const CANONICAL_ALIAS_CLUSTERS: string[][] = [
  ["computer science", "technical", "computer applications", "cs"],
  ["english / communication", "english", "communication", "communication skills", "soft skills"],
  ["maths / aptitude", "maths", "mathematics", "aptitude", "quantitative aptitude"]
];

export function normalizeScopeToken(value: unknown): string {
  const clean = String(value || "").toLowerCase().trim().replace(/\s+/g, " ");
  return GENERIC_TOKENS.has(clean) ? "" : clean;
}

/** Expands a group/subject token into canonical group aliases when applicable. */
export function expandCanonicalGroupAliases(token: string): string[] {
  const norm = normalizeScopeToken(token);
  if (!norm) return [];
  const out = new Set<string>([norm]);
  for (const cluster of CANONICAL_ALIAS_CLUSTERS) {
    if (cluster.includes(norm)) {
      for (const alias of cluster) out.add(alias);
    }
  }
  return Array.from(out);
}

/**
 * Splits multi-value subject strings while preserving compound canonical names
 * like "English / Communication" or "Maths / Aptitude".
 */
export function extractScopeTokens(value: unknown): string[] {
  const full = normalizeScopeToken(value);
  if (!full) return [];
  const tokens = new Set<string>([full]);

  // Expand slash-separated compound phrases only if not solely a single subject
  for (const part of String(value || "").split(/[,;|\n]+/)) {
    const t = normalizeScopeToken(part);
    if (t) tokens.add(t);
  }
  return Array.from(tokens);
}

function addExpandedGroupTags(target: Set<string>, raw: unknown) {
  for (const tok of extractScopeTokens(raw)) {
    for (const alias of expandCanonicalGroupAliases(tok)) {
      target.add(alias);
    }
  }
}

export function resolveSmeWorkspaceScope(input: SmeScopeInput): ResolvedSmeScope {
  const { sme, subjectGroups = [], mentors = [], subjectsCatalog = [] } = input;
  const groupTags = new Set<string>();
  const directSubjectTokens = new Set<string>();
  const allowedSubjectNames = new Set<string>();
  const allowedMentorIds = new Set<string>();
  const subjectToGroupMap = new Map<string, string>();

  // 1. Index subjects catalog -> canonical group
  for (const sub of subjectsCatalog) {
    const sName = normalizeScopeToken(sub?.name);
    if (!sName) continue;
    const rawGroup =
      normalizeScopeToken(sub?.subject_group) ||
      normalizeScopeToken(sub?.mentor_group) ||
      normalizeScopeToken(sub?.department);
    if (rawGroup) {
      subjectToGroupMap.set(sName, rawGroup);
    }
  }

  if (!sme) {
    return {
      hasScope: false,
      label: "",
      groupTags,
      directSubjectTokens,
      allowedSubjectNames,
      allowedMentorIds,
      subjectToGroupMap
    };
  }

  const smeId = String(sme.id || "").trim();

  // 2. Collect group ownership from lead subject_groups & SME profile fields
  const leadGroupNames: string[] = [];
  for (const sg of subjectGroups) {
    if (smeId && String(sg?.lead_sme_id || "").trim() === smeId && sg?.name) {
      leadGroupNames.push(sg.name);
      addExpandedGroupTags(groupTags, sg.name);
    }
  }

  for (const cand of [sme.head_subject_group, sme.mentor_group, sme.department]) {
    addExpandedGroupTags(groupTags, cand);
  }

  for (const subTok of extractScopeTokens(sme.subject)) {
    directSubjectTokens.add(subTok);
    // Add SME.subject to groupTags as well (Admins store group/domain in sme.subject)
    addExpandedGroupTags(groupTags, subTok);
    allowedSubjectNames.add(subTok);
  }

  // Known subject-group names from subject_groups table also inform matching
  const hasScope = groupTags.size > 0 || directSubjectTokens.size > 0;

  // 3. Expand allowed subjects from catalog where subject's group matches SME's groupTags
  if (hasScope) {
    for (const sub of subjectsCatalog) {
      const sName = normalizeScopeToken(sub?.name);
      if (!sName) continue;
      const sGroup = subjectToGroupMap.get(sName) || "";
      const sGroupAliases = sGroup ? expandCanonicalGroupAliases(sGroup) : [];
      if (
        sGroupAliases.some(a => groupTags.has(a)) ||
        directSubjectTokens.has(sName)
      ) {
        allowedSubjectNames.add(sName);
      }
    }
  }

  // 4. Resolve mentors whose group, department, or subjects belong to SME scope
  if (hasScope) {
    for (const m of mentors) {
      const mId = String(m?.id || "").trim();
      if (!mId) continue;
      if (String(m?.status || "Active").toLowerCase().trim() === "inactive") continue;

      let matched = false;
      for (const field of [m.mentor_group, m.subject_group, m.department]) {
        for (const tok of extractScopeTokens(field)) {
          if (expandCanonicalGroupAliases(tok).some(a => groupTags.has(a))) {
            matched = true;
            break;
          }
        }
        if (matched) break;
      }

      if (!matched && m.subjects) {
        for (const subTok of extractScopeTokens(m.subjects)) {
          if (allowedSubjectNames.has(subTok) || directSubjectTokens.has(subTok)) {
            matched = true;
            break;
          }
          const catGrp = subjectToGroupMap.get(subTok);
          if (catGrp && expandCanonicalGroupAliases(catGrp).some(a => groupTags.has(a))) {
            matched = true;
            break;
          }
          if (expandCanonicalGroupAliases(subTok).some(a => groupTags.has(a))) {
            matched = true;
            break;
          }
        }
      }

      if (matched) {
        allowedMentorIds.add(mId);
      }
    }
  }

  const label =
    leadGroupNames[0] ||
    String(sme.head_subject_group || "").trim() ||
    String(sme.mentor_group || "").trim() ||
    String(sme.subject || "").trim() ||
    String(sme.department || "").trim();

  return {
    hasScope,
    label,
    groupTags,
    directSubjectTokens,
    allowedSubjectNames,
    allowedMentorIds,
    subjectToGroupMap
  };
}

export function isSubjectInSmeScope(
  subjectName: unknown,
  scope: ResolvedSmeScope
): boolean {
  if (!scope.hasScope) return true;
  const sNorm = normalizeScopeToken(subjectName);
  if (!sNorm) return false;

  // Explicit group check from subjects catalog prevents cross-group leakage
  const catGroup = scope.subjectToGroupMap.get(sNorm);
  if (catGroup) {
    const catAliases = expandCanonicalGroupAliases(catGroup);
    if (catAliases.some(a => scope.groupTags.has(a))) return true;
    // Subject explicitly belongs to another group unless explicitly listed on SME's subject
    return scope.directSubjectTokens.has(sNorm);
  }

  if (scope.allowedSubjectNames.has(sNorm) || scope.directSubjectTokens.has(sNorm)) {
    return true;
  }

  return expandCanonicalGroupAliases(sNorm).some(a => scope.groupTags.has(a));
}

export function isMentorInSmeScope(
  mentor: {
    id?: string | null;
    mentor_id?: string | null;
    department?: string | null;
    mentor_group?: string | null;
    subject_group?: string | null;
    subjects?: string | null;
  } | null | undefined,
  scope: ResolvedSmeScope
): boolean {
  if (!scope.hasScope) return true;
  if (!mentor) return false;
  const id = String(mentor.id || mentor.mentor_id || "").trim();
  if (id && scope.allowedMentorIds.has(id)) return true;

  for (const field of [mentor.mentor_group, mentor.subject_group, mentor.department]) {
    for (const tok of extractScopeTokens(field)) {
      if (expandCanonicalGroupAliases(tok).some(a => scope.groupTags.has(a))) return true;
    }
  }
  if (mentor.subjects) {
    for (const subTok of extractScopeTokens(mentor.subjects)) {
      if (isSubjectInSmeScope(subTok, scope)) return true;
    }
  }
  return false;
}

export function isWeeklyPlanInSmeScope(
  plan: {
    mentor_id?: string | null;
    subject?: string | null;
    department?: string | null;
  },
  scope: ResolvedSmeScope
): boolean {
  if (!scope.hasScope) return true;

  const subjNorm = normalizeScopeToken(plan?.subject);
  const catGroup = subjNorm ? scope.subjectToGroupMap.get(subjNorm) : undefined;

  // 1. When subject is mapped to a subject_group in catalog, enforce strict group match
  if (catGroup) {
    return (
      expandCanonicalGroupAliases(catGroup).some(a => scope.groupTags.has(a)) ||
      scope.directSubjectTokens.has(subjNorm)
    );
  }

  // 2. Uncataloged subject: match subject name/aliases, plan department, or mapped mentor
  if (subjNorm && isSubjectInSmeScope(plan?.subject, scope)) {
    return true;
  }

  const deptNorm = normalizeScopeToken(plan?.department);
  if (deptNorm && expandCanonicalGroupAliases(deptNorm).some(a => scope.groupTags.has(a))) {
    return true;
  }

  const mentorId = String(plan?.mentor_id || "").trim();
  if (mentorId && scope.allowedMentorIds.has(mentorId)) {
    return true;
  }

  return false;
}

export function isSkillRecordInSmeScope(
  record: {
    mentor_id?: string | null;
    subject?: string | null;
  },
  scope: ResolvedSmeScope
): boolean {
  if (!scope.hasScope) return true;

  const subjNorm = normalizeScopeToken(record?.subject);
  const catGroup = subjNorm ? scope.subjectToGroupMap.get(subjNorm) : undefined;
  if (catGroup) {
    return (
      expandCanonicalGroupAliases(catGroup).some(a => scope.groupTags.has(a)) ||
      scope.directSubjectTokens.has(subjNorm)
    );
  }

  if (subjNorm && isSubjectInSmeScope(record?.subject, scope)) {
    return true;
  }

  const mentorId = String(record?.mentor_id || "").trim();
  if (mentorId && scope.allowedMentorIds.has(mentorId)) {
    return true;
  }

  return false;
}
