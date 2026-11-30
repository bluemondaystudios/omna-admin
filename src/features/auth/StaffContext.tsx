import { createContext, useContext } from 'react';
import type { StaffProfile } from '../../lib/roles';

export const StaffContext = createContext<StaffProfile | null>(null);

/** The signed-in staff member (available inside RequireAuth). */
export function useStaff(): StaffProfile | null {
  return useContext(StaffContext);
}
