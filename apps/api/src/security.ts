export function validateSecrets(jwt: string, internal: string) {
  for (const secret of [jwt, internal]) {
    if (secret.trim().length < 32 || /^(dev-|replace_with_)/i.test(secret.trim())) {
      throw new Error('Production requires custom JWT_SECRET and INTERNAL_API_SECRET of at least 32 characters');
    }
  }
  if (jwt === internal) throw new Error('Production secrets must be distinct');
}

type Assignment = { role: { key: string; permissions: string[] } };

export function permits(assignments: Assignment[], permission: string) {
  if (permission === 'members.read') return true;
  return assignments.some(({ role }) => {
    if (!['owner', 'chief_admin', 'admin'].includes(role.key)) return false;
    return role.permissions.includes('*') || role.permissions.includes(permission) ||
      (permission === 'roles.assign' && role.permissions.includes('roles.manage'));
  });
}
