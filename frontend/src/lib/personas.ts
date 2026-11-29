import { useQuery } from "@tanstack/react-query";
import { records } from "@/api/modules";
import type { Role } from "@/api/types";

type Staff = Exclude<Role, "student">;

/**
 * Synthetic demo actor for each simulated role (the student role uses the picked student).
 * The backend is the source (GET /api/people, core/common.py DEMO_PEOPLE: the names Team P6/P7 agreed);
 * these defaults are the same names, used until it answers and in unit tests.
 */
export const PERSONAS: Record<Staff, { name: string; org: string }> = {
  employer: { name: "Emirates Group HR (synthetic)", org: "Employer HR / reviewer" },
  coordinator: { name: "Sara Al Hammadi", org: "Co-op coordinator" },
  reviewer: { name: "Maya Chen", org: "Learning reviewer" },
  supervisor: { name: "R. Khan", org: "Workplace supervisor" },
  advisor: { name: "Dr. Ahmed Youssef", org: "Academic advisor" },
};

export function usePersona(role: Staff): { name: string; org: string } {
  const people = useQuery({ queryKey: ["people"], queryFn: records.people, staleTime: Infinity, retry: false });
  const p = people.data?.people[role];
  return p ? { name: p.name, org: p.role } : PERSONAS[role];
}
