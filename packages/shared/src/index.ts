export type Platform = 'telegram' | 'discord';
export type AccountLinkStatus = 'pending' | 'active' | 'revoked';

export interface HealthResponse {
  status: 'ok';
  service: string;
  timestamp: string;
}

export const PLATFORM_ROLES = [
  'owner', 'chief_admin', 'admin', 'moderator', 'vip', 'user', 'guest'
] as const;
export type PlatformRole = typeof PLATFORM_ROLES[number];
