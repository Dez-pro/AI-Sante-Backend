export enum UserRole {
  PATIENT = 'patient',
  MEDECIN = 'medecin',
  ADMIN = 'admin',
  SUPER_ADMIN = 'super_admin',
}

export enum DoctorStatus {
  INCOMPLETE_PROFILE = 'incomplete_profile',
  PENDING = 'pending',
  VERIFIED = 'verified',
  REJECTED = 'rejected',
  SUSPENDED = 'suspended',
}

export enum OrganizationType {
  PERSONAL = 'personal',
  CLINIC = 'clinic',
  NGO = 'ngo',
  HOSPITAL = 'hospital',
  PLATFORM = 'platform', // réservé super_admin
}

export enum UserStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  SUSPENDED = 'suspended',
}
