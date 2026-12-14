import {
  Link,
  useNavigate,
  useRouter,
  useRouterState,
} from '@tanstack/react-router';
import {ArrowLeft} from 'lucide-react';
import {ReactNode} from 'react';

type Crumb = {label: string; to?: string};

type PageHeaderProps = {
  breadcrumbs: Crumb[];
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Tighter spacing and a smaller title, for form pages */
  compact?: boolean;
  /**
   * Back arrow. Shown on its own on pages opened from another page (a path
   * deeper than the sidebar's, e.g. /shop-admin/quotations/new); true forces
   * it, false hides it, a path says where to go when there is no history.
   */
  back?: boolean | string;
};

/** Simple back arrow: the previous page, or the parent path */
const BackArrow = ({fallback}: {fallback: string}) => {
  const router = useRouter();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() =>
        window.history.length > 1
          ? router.history.back()
          : navigate({to: fallback as never})
      }
      aria-label="Back"
      title="Back"
      className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-ivory-300 bg-white text-espresso transition-colors hover:border-burgundy hover:text-burgundy"
    >
      <ArrowLeft size={18} />
    </button>
  );
};

const PageHeader = ({
  breadcrumbs,
  title,
  subtitle,
  actions,
  compact = false,
  back,
}: PageHeaderProps) => {
  const pathname = useRouterState({select: (s) => s.location.pathname});
  const parts = pathname.split('/').filter(Boolean);
  // Sidebar pages are /panel/page; anything deeper was opened from a page
  const showBack = back === undefined ? parts.length > 2 : back !== false;
  const fallback =
    typeof back === 'string' ? back : `/${parts.slice(0, 2).join('/')}`;
  return (
    <header
      className={`flex flex-col border-b border-ivory-300 md:flex-row md:items-end md:justify-between ${
        compact ? 'mb-4 gap-2 pb-3' : 'mb-6 gap-4 pb-5'
      }`}
    >
      <div className="flex min-w-0 items-start gap-3">
        {showBack && <BackArrow fallback={fallback} />}
        <div className="min-w-0">
          <nav aria-label="Breadcrumb">
            <ol className="flex flex-wrap items-center gap-1.5 text-label-caps uppercase text-outline">
              {breadcrumbs.map((crumb, i) => (
                <li key={crumb.label} className="flex items-center gap-1.5">
                  {i > 0 && <span aria-hidden="true">/</span>}
                  {crumb.to ? (
                    <Link to={crumb.to} className="hover:text-burgundy">
                      {crumb.label}
                    </Link>
                  ) : (
                    <span aria-current="page" className="text-burgundy">
                      {crumb.label}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
          <h1
            className={`font-serif text-burgundy ${
              compact
                ? 'mt-1 text-headline-sm'
                : 'mt-2 text-headline-lg-mobile md:text-headline-md'
            }`}
          >
            {title}
          </h1>
          {subtitle && (
            <p className="mt-1 text-body-md text-on-surface-variant">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
};

export default PageHeader;
