import React, { createContext, useContext } from 'react';
import { GlobalCoordinator, Student } from '../types';
import {
  isMasterUser,
  isProfessorDomain,
  isStudentAssociatedWithUser,
  normalizeEmail
} from '../lib/firebase';

export interface AccessContextValue {
  userEmail: string;
  currentUid: string;
  displayName: string;
  isMaster: boolean;
  isProfDomain: boolean;
  coordinatorProfile: GlobalCoordinator | null;
  isGlobalCoordinator: boolean;
  hasGlobalReadAccess: boolean;
  canEditStudent: (
    student: Pick<Student, 'createdBy' | 'tutorContact' | 'tutorId' | 'approvedProfessors'>
  ) => boolean;
  refreshCoordinatorAccess?: () => Promise<void>;
}

const defaultContextValue: AccessContextValue = {
  userEmail: '',
  currentUid: '',
  displayName: '',
  isMaster: false,
  isProfDomain: false,
  coordinatorProfile: null,
  isGlobalCoordinator: false,
  hasGlobalReadAccess: false,
  canEditStudent: () => false
};

const AccessContext = createContext<AccessContextValue>(defaultContextValue);

interface AccessProviderProps {
  userEmail: string;
  currentUid: string;
  displayName: string;
  coordinatorProfile: GlobalCoordinator | null;
  refreshCoordinatorAccess?: () => Promise<void>;
  children: React.ReactNode;
}

export const AccessProvider: React.FC<AccessProviderProps> = ({
  userEmail,
  currentUid,
  displayName,
  coordinatorProfile,
  refreshCoordinatorAccess,
  children
}) => {
  const normalized = normalizeEmail(userEmail);
  const isMaster = isMasterUser(normalized);
  const isProfDomain = isProfessorDomain(normalized);
  const isGlobalCoordinator = Boolean(coordinatorProfile);
  const hasGlobalReadAccess = isGlobalCoordinator;

  const canEditStudent = React.useCallback(
    (student: Pick<Student, 'createdBy' | 'tutorContact' | 'tutorId' | 'approvedProfessors'>) => {
      if (isGlobalCoordinator) return false;
      return isStudentAssociatedWithUser(student, normalized, currentUid);
    },
    [isGlobalCoordinator, normalized, currentUid]
  );

  const value = React.useMemo<AccessContextValue>(
    () => ({
      userEmail: normalized,
      currentUid,
      displayName,
      isMaster,
      isProfDomain,
      coordinatorProfile,
      isGlobalCoordinator,
      hasGlobalReadAccess,
      canEditStudent,
      refreshCoordinatorAccess
    }),
    [
      normalized,
      currentUid,
      displayName,
      isMaster,
      isProfDomain,
      coordinatorProfile,
      isGlobalCoordinator,
      hasGlobalReadAccess,
      canEditStudent,
      refreshCoordinatorAccess
    ]
  );

  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
};

export function useAccess(): AccessContextValue {
  return useContext(AccessContext);
}
