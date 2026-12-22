import type { SessionInfo } from "@nokey/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Button } from "@/components/sodium/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableLoading,
  TableRow,
} from "@/components/sodium/ui/table";
import { Tag } from "@/components/sodium/ui/tag";
import { toast } from "@/components/sodium/ui/toast";
import { useSetSessionUser } from "@/hooks/use-session";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query";
import { describeUserAgent } from "@/lib/user-agent";

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function SessionsSection() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const setSessionUser = useSetSessionUser();
  const query = useQuery({
    queryKey: queryKeys.sessions,
    queryFn: ({ signal }) => api.sessions(signal),
  });
  const sessions = query.data?.sessions ?? [];
  const others = sessions.filter((s) => !s.current).length;

  const revokeOthers = useMutation({
    mutationFn: api.revokeOtherSessions,
    onSuccess: ({ revoked }) => {
      qc.invalidateQueries({ queryKey: queryKeys.sessions });
      toast.success(revoked === 1 ? "Signed out 1 session" : `Signed out ${revoked} sessions`);
    },
    onError: (e) => toast.fail(e.message),
  });

  const revoke = useMutation({
    mutationFn: (s: SessionInfo) => api.revokeSession(s.id),
    onSuccess: (_, s) => {
      if (s.current) {
        setSessionUser(null);
        navigate("/login", { replace: true });
        return;
      }
      qc.invalidateQueries({ queryKey: queryKeys.sessions });
      toast.success("Session signed out");
    },
    onError: (e) => toast.fail(e.message),
  });

  return (
    <Table
      aria-label="Sessions"
      aria-busy={query.isPending}
      title="Sessions"
      count={query.data ? String(sessions.length) : undefined}
      actions={
        <Button
          size="sm"
          variant="secondary"
          disabled={others === 0}
          pending={revokeOthers.isPending}
          onClick={() => revokeOthers.mutate()}
        >
          Sign out other sessions
        </Button>
      }
    >
      <TableHeader>
        <TableRow>
          <TableHead>Device</TableHead>
          <TableHead>Signed in</TableHead>
          <TableHead>Last active</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {query.isPending ? (
          <TableLoading rows={2} columns={4} />
        ) : (
          sessions.map((s) => (
            <TableRow key={s.id}>
              <TableCell>
                <span className="flex flex-wrap items-center gap-2">
                  {describeUserAgent(s.userAgent)}
                  {s.current && <Tag size="sm">This browser</Tag>}
                  {s.via === "recovery" && (
                    <Tag size="sm" variant="warn">
                      Recovery code
                    </Tag>
                  )}
                </span>
              </TableCell>
              <TableCell className="whitespace-nowrap text-text-2">
                {dateFmt.format(new Date(s.createdAt))}
              </TableCell>
              <TableCell className="whitespace-nowrap text-text-2">
                {s.lastSeenAt ? dateFmt.format(new Date(s.lastSeenAt)) : "Unknown"}
              </TableCell>
              <TableCell className="text-end">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => revoke.mutate(s)}
                  pending={revoke.isPending && revoke.variables?.id === s.id}
                >
                  Sign out
                </Button>
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
