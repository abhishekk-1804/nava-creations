import { redirect } from 'next/navigation';
import { verifyAdminServerSession, type AdminAuthContext } from './auth';

const ALLOWED_PAGE_ADMIN_ROLES = new Set([
  'SUPER_ADMIN',
  'STORE_MANAGER',
  'ORDER_OPERATOR',
  'CATALOG_EDITOR',
]);

/**
 * Enforces Server Component admin session & role authorization before rendering any /admin page.
 */
export async function requireAdminPageSession(
  requiredRoles: readonly string[] = Array.from(ALLOWED_PAGE_ADMIN_ROLES)
): Promise<AdminAuthContext> {
  const session = await verifyAdminServerSession();
  if (!session || !requiredRoles.includes(session.role)) {
    redirect('/admin/login?reauth=1');
  }
  return session;
}
