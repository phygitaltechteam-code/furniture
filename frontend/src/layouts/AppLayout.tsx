import {APP_NAME} from '@/lib/appName';
import Header from '@/components/Header';
import OwnerShopPicker from '@/components/OwnerShopPicker';
import Sidebar from '@/components/Sidebar';
import {useAuthContext} from '@/context/AuthContext';
import useCurrentUser from '@/hooks/useCurrentUser';
import {useOwnerShop} from '@/lib/ownerShop';
import {
  canOpen,
  homeFor,
  inShopPanel,
  roleConfig,
  singleShop,
} from '@/lib/roles';
import {levelOf, moduleOfPath} from '@/lib/shopModules';
import {getErrorMessage} from '@/utils/axios';
import {Link, Navigate, Outlet, useRouterState} from '@tanstack/react-router';
import {Loader2, ShieldAlert} from 'lucide-react';
import {ReactNode, useState} from 'react';

/**
 * Billing screens open full screen, without the sidebar and header: the POS
 * and a single sales bill (Phase 4). They carry their own Back button.
 */
const FULL_SCREEN = [
  /^\/shop-admin\/new-bill\/?$/,
  /^\/(shop-admin|branch-admin)\/(sales|purchase)-bills\/[^/]+\/?$/,
];
export const isFullScreen = (path: string) => FULL_SCREEN.some((r) => r.test(path));

const Centered = ({children}: {children: ReactNode}) => (
  <div className="flex min-h-screen items-center justify-center bg-ivory p-4">
    {children}
  </div>
);

const AppLayout = () => {
  const {isAuthenticated, role: tokenRole, logout} = useAuthContext();
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const pathname = useRouterState({select: (s) => s.location.pathname});
  // Session check with the backend: real role, status, password-change flag
  const {data: me, isPending, isError, error} = useCurrentUser();
  const ownerShop = useOwnerShop(me?.id);

  if (!isAuthenticated) return <Navigate to="/signin" />;

  if (isPending) {
    return (
      <Centered>
        <Loader2 className="animate-spin text-burgundy" aria-label="Loading" />
      </Centered>
    );
  }

  if (isError) {
    return (
      <Centered>
        <div className="panel max-w-md p-8 text-center">
          <h1 className="font-serif text-headline-sm text-burgundy">
            You are signed out
          </h1>
          <p className="mt-2 text-body-sm text-on-surface-variant">
            {getErrorMessage(error, 'Your session could not be checked.')}
          </p>
          <button onClick={logout} className="btn-primary mt-6">
            Sign in again
          </button>
        </div>
      </Centered>
    );
  }

  // A token whose role no longer matches the account is not trusted
  if (me.role !== tokenRole || !roleConfig(me.role)) {
    return (
      <Centered>
        <div className="panel max-w-md p-8 text-center">
          <h1 className="font-serif text-headline-sm text-burgundy">
            No access
          </h1>
          <p className="mt-2 text-body-sm text-on-surface-variant">
            This account cannot use the {APP_NAME} panel, or its role has
            changed. Please sign in again.
          </p>
          <button onClick={logout} className="btn-primary mt-6">
            Sign in again
          </button>
        </div>
      </Centered>
    );
  }

  // A password someone else chose is replaced before anything else; the
  // server refuses every other request until then
  if (me.mustChangePassword) {
    if (pathname !== '/change-password') {
      return <Navigate to="/change-password" />;
    }
    return (
      <Centered>
        <div className="w-full max-w-xl">
          <p className="mb-4 rounded border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            Your password was set by someone else. Choose your own password to
            continue.
          </p>
          <Outlet />
          <button
            type="button"
            onClick={logout}
            className="mt-4 text-xs text-outline underline"
          >
            Sign out
          </button>
        </div>
      </Centered>
    );
  }

  if (pathname === '/') {
    // A single-shop owner starts in their shop (the picker opens the only one)
    const to =
      me.role === 'ADMIN' && singleShop(me)
        ? '/shop-admin/dashboard'
        : homeFor(me.role);
    return <Navigate to={to} />;
  }

  const allowed = canOpen(me.role, pathname, me.permissions);
  // Employees with view access only: say so, since saving will be refused
  const shopModule = me.role === 'EMPLOYEE' ? moduleOfPath(pathname) : null;
  const viewOnly =
    !!shopModule && levelOf(me.permissions, shopModule) === 'view';
  // A company admin on the shop screens works in one shop: which one?
  const pickShop = me.role === 'ADMIN' && inShopPanel(pathname) && !ownerShop;

  if (allowed && !pickShop && isFullScreen(pathname)) {
    return (
      <div className="h-screen overflow-hidden bg-ivory">
        <Outlet />
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-ivory">
      <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
      <div className="relative flex flex-1 flex-col overflow-y-auto overflow-x-hidden">
        <Header sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
        <main className="flex-1">
          <div className="mx-auto max-w-screen-2xl p-4 md:p-6 2xl:p-10">
            {allowed && pickShop ? (
              <OwnerShopPicker userId={me.id} />
            ) : allowed ? (
              <>
                {viewOnly && (
                  <p className="mb-4 rounded border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
                    You can view this page. Ask your branch manager if you need to
                    make changes.
                  </p>
                )}
                <Outlet />
              </>
            ) : (
              <div className="panel mx-auto mt-8 max-w-md p-8 text-center">
                <ShieldAlert
                  size={28}
                  strokeWidth={1.5}
                  className="mx-auto text-burgundy"
                />
                <h1 className="mt-3 font-serif text-headline-sm text-burgundy">
                  Access denied
                </h1>
                <p className="mt-2 text-body-sm text-on-surface-variant">
                  Your account ({roleConfig(me.role)?.label}) cannot open this
                  page.
                </p>
                <Link to={homeFor(me.role)} className="btn-primary mt-6">
                  Go to my dashboard
                </Link>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};

export default AppLayout;
