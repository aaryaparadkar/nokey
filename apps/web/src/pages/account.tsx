import type { Passkey } from "@nokey/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { ApiTokensSection } from "@/components/account/api-tokens-section";
import { DeleteAccountSection } from "@/components/account/delete-account-section";
import { RecoveryCodesSection } from "@/components/account/recovery-codes-section";
import { SessionsSection } from "@/components/account/sessions-section";
import { Edit, Icon, TrashCan } from "@/components/sodium/icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/sodium/ui/alert";
import { Button } from "@/components/sodium/ui/button";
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
import { Field, FieldDescription, FieldLabel } from "@/components/sodium/ui/field";
import { Input } from "@/components/sodium/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableLoading,
  TableRow,
  TableRowAction,
  TableRowActions,
} from "@/components/sodium/ui/table";
import { Tag } from "@/components/sodium/ui/tag";
import { toast } from "@/components/sodium/ui/toast";
import { useSession } from "@/hooks/use-session";
import { api } from "@/lib/api";
import { addPasskey, type PasskeyError } from "@/lib/passkey";
import { queryKeys } from "@/lib/query";

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const relFmt = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function lastUsed(iso: string | null) {
  if (!iso) return "Never";
  const days = Math.round((Date.parse(iso) - Date.now()) / 86_400_000);
  return days > -30 ? relFmt.format(days, "day") : dateFmt.format(new Date(iso));
}

export const passkeyName = (p: Passkey) => p.nickname ?? p.provider ?? "Passkey";

export function AccountPage() {
  const { user, isLoading } = useSession();
  if (!isLoading && !user) return <Navigate to="/login?next=/account" replace />;
  return (
    <div className="space-y-6">
      <h1 className="type-title">Account</h1>
      <div className="space-y-4">
        <PasskeysSection />
      </div>
      <RecoveryCodesSection />
      <SessionsSection />
      <ApiTokensSection />
      <DeleteAccountSection handle={user?.handle ?? null} />
    </div>
  );
}

function PasskeysSection() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const recovered = params.get("recovered") === "1";
  const [renaming, setRenaming] = useState<Passkey | null>(null);
  const [deleting, setDeleting] = useState<Passkey | null>(null);

  const query = useQuery({
    queryKey: queryKeys.passkeys,
    queryFn: ({ signal }) => api.passkeys(signal),
  });
  const passkeys = query.data?.passkeys ?? [];
  const onlyOne = passkeys.length <= 1;

  const add = useMutation<Passkey, PasskeyError>({
    mutationFn: () => addPasskey(),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: queryKeys.passkeys });
      toast.success(`Added ${passkeyName(p)}`);
      setRenaming(p); // offer a name while they remember which device it was
      if (recovered) setParams({}, { replace: true });
    },
  });

  return (
    <>
      {recovered && (
        <Alert status="warn">
          <AlertTitle>You signed in with a recovery code</AlertTitle>
          <AlertDescription>
            Add a new passkey now so you're not relying on codes. Then delete any passkey you've
            lost and check your recovery codes.
          </AlertDescription>
        </Alert>
      )}
      {add.error && add.error.kind !== "cancelled" && (
        <Alert status="fail">
          <AlertTitle>Could not add a passkey</AlertTitle>
          <AlertDescription>{add.error.message}</AlertDescription>
        </Alert>
      )}
      {query.data && onlyOne && !recovered && (
        <Alert status="warn" announce={false}>
          <AlertTitle>You have one passkey</AlertTitle>
          <AlertDescription>
            If you lose it you lose the account. Add a second one on another device or password
            manager.
          </AlertDescription>
        </Alert>
      )}

      <Table
        aria-label="Passkeys"
        aria-busy={query.isPending}
        title="Passkeys"
        count={query.data ? String(passkeys.length) : undefined}
        actions={
          <Button size="sm" onClick={() => add.mutate()} pending={add.isPending}>
            Add passkey
          </Button>
        }
      >
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Kind</TableHead>
            <TableHead>Added</TableHead>
            <TableHead>Last used</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {query.isPending ? (
            <TableLoading rows={2} columns={4} />
          ) : (
            passkeys.map((p) => {
              const name = passkeyName(p);
              return (
                <TableRow key={p.id}>
                  <TableCell className="max-w-72 truncate">
                    {name}
                    {p.nickname && p.provider && (
                      <span className="ms-2 text-text-2">{p.provider}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Tag size="sm" variant={p.backedUp ? "outline" : "neutral"}>
                      {p.backedUp ? "Synced" : "This device only"}
                    </Tag>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-text-2">
                    {dateFmt.format(new Date(p.createdAt))}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-between gap-3">
                      <span className="whitespace-nowrap text-text-2">
                        {lastUsed(p.lastUsedAt)}
                      </span>
                      <TableRowActions aria-label={`Actions for ${name}`}>
                        <TableRowAction
                          aria-label={`Rename ${name}`}
                          onClick={() => setRenaming(p)}
                        >
                          <Icon icon={Edit} />
                        </TableRowAction>
                        <TableRowAction
                          aria-label={
                            onlyOne ? `Can't delete ${name}, your only passkey` : `Delete ${name}`
                          }
                          disabled={onlyOne}
                          focusableWhenDisabled
                          onClick={() => setDeleting(p)}
                        >
                          <Icon icon={TrashCan} />
                        </TableRowAction>
                      </TableRowActions>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>

      <RenameDialog passkey={renaming} onClose={() => setRenaming(null)} />
      <DeleteDialog passkey={deleting} onClose={() => setDeleting(null)} />
    </>
  );
}

function RenameDialog({ passkey, onClose }: { passkey: Passkey | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [value, setValue] = useState("");
  const [shownFor, setShownFor] = useState<string | null>(null);
  // Reset the field each time a different passkey opens the dialog.
  if (passkey && passkey.id !== shownFor) {
    setShownFor(passkey.id);
    setValue(passkey.nickname ?? "");
  }
  return (
    <Dialog open={passkey !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => e.preventDefault()} className="contents" aria-label="Rename passkey">
          <DialogHeader>
            <DialogTitle>Rename passkey</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogDescription>A name helps you tell your passkeys apart.</DialogDescription>
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                maxLength={64}
                placeholder={passkey?.provider ?? "Work laptop"}
                autoFocus
              />
              <FieldDescription>Leave empty to use the provider's name.</FieldDescription>
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose>Cancel</DialogClose>
            <DialogAction
              type="submit"
              onAction={async () => {
                if (!passkey) return;
                await api.renamePasskey(passkey.id, { nickname: value.trim() || null });
                await qc.invalidateQueries({ queryKey: queryKeys.passkeys });
                onClose();
              }}
            >
              Save name
            </DialogAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ passkey, onClose }: { passkey: Passkey | null; onClose: () => void }) {
  const qc = useQueryClient();
  const name = passkey ? passkeyName(passkey) : "";
  return (
    <Dialog role="alertdialog" open={passkey !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {name}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <DialogDescription>
            It will stop working for nokey right away. Your device or password manager may still
            list it until you remove it there too.
          </DialogDescription>
        </DialogBody>
        <DialogFooter>
          <DialogClose>Keep passkey</DialogClose>
          <DialogAction
            variant="destructive"
            onAction={async () => {
              if (!passkey) return;
              await api.deletePasskey(passkey.id);
              await qc.invalidateQueries({ queryKey: queryKeys.passkeys });
              toast.success(`Deleted ${name}`);
              onClose();
            }}
          >
            Delete passkey
          </DialogAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
