import { LANGUAGES, type PasteSummary, type Visibility } from "@nokey/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { DeletePasteDialog } from "@/components/delete-paste-dialog";
import { Icon, TrashCan } from "@/components/sodium/icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/sodium/ui/alert";
import { buttonVariants } from "@/components/sodium/ui/button";
import { CopyButton } from "@/components/sodium/ui/copy-button";
import { SegmentedControl, SegmentedControlItem } from "@/components/sodium/ui/segmented-control";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableLoading,
  TableRow,
  TableRowAction,
  TableRowActions,
} from "@/components/sodium/ui/table";
import { Tag } from "@/components/sodium/ui/tag";
import { useSession } from "@/hooks/use-session";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query";

type Filter = "all" | Visibility;
const FILTERS: Record<Filter, string> = {
  all: "All",
  public: "Public",
  unlisted: "Unlisted",
  private: "Private",
};
const COLUMNS = 5;

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const languageName = (id: string) => LANGUAGES[id as keyof typeof LANGUAGES] ?? id;

export function MyPastesPage() {
  const { user, isLoading: sessionLoading } = useSession();
  const [filter, setFilter] = useState<Filter>("all");
  const [deleting, setDeleting] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.myPastes,
    queryFn: ({ signal }) => api.myPastes(signal),
    enabled: !!user,
  });

  if (!sessionLoading && !user) return <Navigate to="/login?next=/me" replace />;

  const all = query.data?.pastes ?? [];
  const count = (f: Filter) =>
    f === "all" ? all.length : all.filter((p) => p.visibility === f).length;
  const rows = filter === "all" ? all : all.filter((p) => p.visibility === filter);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="type-title">My pastes</h1>
        <Link to="/new" className={buttonVariants()}>
          New paste
        </Link>
      </div>

      {query.error && (
        <Alert status="fail">
          <AlertTitle>Could not load your pastes</AlertTitle>
          <AlertDescription>{query.error.message}</AlertDescription>
        </Alert>
      )}

      <Table
        aria-label="My pastes"
        aria-busy={query.isPending}
        title="Pastes"
        count={query.data ? String(all.length) : undefined}
        toolbar={
          <SegmentedControl
            size="sm"
            aria-label="Filter by visibility"
            value={filter}
            onValueChange={(v) => setFilter(v as Filter)}
          >
            {(Object.keys(FILTERS) as Filter[]).map((f) => (
              <SegmentedControlItem key={f} value={f} count={query.data ? count(f) : undefined}>
                {FILTERS[f]}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        }
      >
        <TableHeader>
          <TableRow>
            <TableHead>Title</TableHead>
            <TableHead>Language</TableHead>
            <TableHead>Visibility</TableHead>
            <TableHead numeric>Views</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {query.isPending ? (
            <TableLoading columns={[{}, {}, {}, { numeric: true }, {}]} />
          ) : rows.length === 0 ? (
            <TableEmpty
              colSpan={COLUMNS}
              reason={all.length ? "no-results" : "empty"}
              title={all.length ? `No ${filter} pastes` : "No pastes yet"}
              description={
                all.length ? undefined : "Pastes you create while signed in show up here."
              }
              action={
                all.length ? undefined : (
                  <Link to="/new" className={buttonVariants({ variant: "secondary" })}>
                    Create a paste
                  </Link>
                )
              }
            />
          ) : (
            rows.map((p) => <PasteRow key={p.id} paste={p} onDelete={() => setDeleting(p.id)} />)
          )}
        </TableBody>
      </Table>

      <DeletePasteDialog
        id={deleting}
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </div>
  );
}

function PasteRow({ paste, onDelete }: { paste: PasteSummary; onDelete: () => void }) {
  const name = paste.encrypted ? "Encrypted paste" : paste.title || "Untitled paste";
  return (
    <TableRow>
      <TableCell className="max-w-80 truncate">
        <Link to={`/p/${paste.id}`} className="hover:underline">
          {name}
        </Link>
        {paste.encrypted && (
          <Tag size="sm" className="ms-2">
            E2E
          </Tag>
        )}
        {paste.burnAfterRead && (
          <Tag size="sm" variant="warn" className="ms-2">
            Burns
          </Tag>
        )}
      </TableCell>
      <TableCell className={paste.encrypted ? "text-text-2" : undefined}>
        {paste.encrypted ? "Hidden" : languageName(paste.language)}
      </TableCell>
      <TableCell>
        <Tag size="sm" variant="outline">
          {paste.visibility}
        </Tag>
      </TableCell>
      <TableCell numeric>{paste.views}</TableCell>
      <TableCell>
        <div className="flex items-center justify-between gap-3">
          <span className="whitespace-nowrap text-text-2">
            {dateFmt.format(new Date(paste.createdAt))}
          </span>
          <TableRowActions aria-label={`Actions for ${name}`}>
            <CopyButton
              size="icon-sm"
              value={`${location.origin}/p/${paste.id}`}
              label={`link to ${name}`}
            />
            <TableRowAction aria-label={`Delete ${name}`} onClick={onDelete}>
              <Icon icon={TrashCan} />
            </TableRowAction>
          </TableRowActions>
        </div>
      </TableCell>
    </TableRow>
  );
}
