"use client";

import React from "react";
import { SuggestionInput } from "./SuggestionInput";

export interface RoomInputProps {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

/**
 * Classroom/room field: free text allowed, campus rooms suggested.
 * Trims on blur so saved room maps never carry stray whitespace.
 */
export const RoomInput: React.FC<RoomInputProps> = ({
  value,
  onChange,
  suggestions,
  placeholder = "e.g. Room 101, Lab 3, Hall A",
  ariaLabel,
  disabled = false,
}) => (
  <SuggestionInput
    value={value}
    onChange={onChange}
    suggestions={suggestions}
    placeholder={placeholder}
    ariaLabel={ariaLabel}
    disabled={disabled}
    trimOnBlur
  />
);

export default RoomInput;
