import type { ApiTokenInfo } from "@nokey/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/sodium/ui/button";
import { CopyButton } from "@/components/sodium/ui/copy-button";
import {
  Dialog,
  DialogAction,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/sodium/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/sodium/ui/field";
import { Input } from "@/components/sodium/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableLoading,
  TableRow,
} from "@/components/sodium/ui/table";
import { toast } from "@/components/sodium/ui/toast";
import { ApiError, api } from "@/lib/api";
import { queryKeys } from "@/lib/query";

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function ApiTokensSection() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.apiTokens,
    queryFn: ({ signal }) => api.apiTokens(signal),
  });
  const tokens = query.data?.tokens ?? [];
  const [open, setOpen] = useState(false);

  const revoke = useMutation({
    mutationFn: (t: ApiTokenInfo) => api.revokeApiToken(t.id),
    onSuccess: (_, t) => {
      qc.invalidateQueries({ queryKey: queryKeys.apiTokens });
      toast.success(`Revoked "${t.name}"`);
    },
    onError: (e) => toast.fail(e.message),
  });

  return (
    <>
      <Table
        aria-label="API tokens"
        aria-busy={query.isPending}
        title="API tokens"
        count={query.data ? String(tokens.length) : undefined}
        actions={
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            New token
          </Button>
        }
      >
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Token</TableHead>
            <TableHead>Created</TableHead>
            <TableHead>Last used</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {query.isPending ? (
            <TableLoading rows={1} columns={5} />
          ) : tokens.length === 0 ? (
            <TableEmpty
              colSpan={5}
              title="No tokens"
              description="Tokens let the nokey CLI and scripts create and manage your pastes. They can't touch passkeys, sessions or your account."
            />
          ) : (
            tokens.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="max-w-60 truncate">{t.name}</TableCell>
                <TableCell className="type-code-sm text-text-2">{t.prefix}…</TableCell>
                <TableCell className="whitespace-nowrap text-text-2">
                  {dateFmt.format(new Date(t.createdAt))}
                </TableCell>
                <TableCell className="whitespace-nowrap text-text-2">
                  {t.lastUsedAt ? dateFmt.format(new Date(t.lastUsedAt)) : "Never"}
                </TableCell>
                <TableCell className="text-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => revoke.mutate(t)}
                    pending={revoke.isPending && revoke.variables?.id === t.id}
                  >
                    Revoke
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      <NewTokenDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** One dialog, two steps: name the token, then show it once. */
function NewTokenDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setError(null);
    try {
      const res = await api.createApiToken({ name: name.trim() });
      setToken(res.token);
      await qc.invalidateQueries({ queryKey: queryKeys.apiTokens });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create the token");
    }
  };

  const loginCmd = token ? `nokey login --url ${location.origin} ${token}` : "";

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(o) => {
        if (!o) {
          setToken(null);
          setName("");
          setError(null);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{token ? "Copy your token" : "New API token"}</DialogTitle>
        </DialogHeader>
        {token ? (
          <>
            <DialogBody>
              <DialogDescription>
                This is the only time it's shown; nokey keeps just a hash. Treat it like a password.
                It can create, read and delete your pastes.
              </DialogDescription>
              <div className="flex items-center gap-2 bg-well p-3">
                <code className="type-code-sm min-w-0 flex-1 select-all break-all">{token}</code>
                <CopyButton value={token} label="token" />
              </div>
              <p className="type-body-sm text-text-2">Sign the CLI in with it:</p>
              <div className="flex items-center gap-2 bg-well p-3">
                <code className="type-code-sm min-w-0 flex-1 select-all break-all">{loginCmd}</code>
                <CopyButton value={loginCmd} label="command" />
              </div>
            </DialogBody>
            <DialogFooter>
              <DialogAction>Done</DialogAction>
            </DialogFooter>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) create();
            }}
          >
            <DialogBody>
              <Field invalid={!!error}>
                <FieldLabel>Name</FieldLabel>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                  placeholder="Work laptop CLI"
                  autoFocus
                />
                {error && <FieldError>{error}</FieldError>}
              </Field>
            </DialogBody>
            <DialogFooter>
              <DialogClose>Cancel</DialogClose>
              <DialogAction close={false} onAction={create} disabled={!name.trim()}>
                Create token
              </DialogAction>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
