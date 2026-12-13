import { LANGUAGES, type PasteResponse } from "@nokey/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { CodeView } from "@/components/code-view";
import { Alert, AlertDescription, AlertTitle } from "@/components/sodium/ui/alert";
import { Button, buttonVariants } from "@/components/sodium/ui/button";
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/sodium/ui/empty-state";
import {
  Frame,
  FrameActions,
  FrameBody,
  FrameFooter,
  FrameHeader,
  FrameMeta,
  FrameTitle,
} from "@/components/sodium/ui/frame";
import { Tag } from "@/components/sodium/ui/tag";
import { toast } from "@/components/sodium/ui/toast";
import { type ApiError, api } from "@/lib/api";
import { queryKeys } from "@/lib/query";

const languageName = (id: string) => LANGUAGES[id as keyof typeof LANGUAGES] ?? id;

function timeLeft(iso: string) {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return "Expiring";
  const min = Math.round(ms / 60_000);
  if (min < 60) return `Expires in ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `Expires in ${h} h`;
  return `Expires in ${Math.round(h / 24)} days`;
}

export function PastePage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const justCreated = (location.state as { created?: boolean } | null)?.created === true;
  // A revealed burn paste lives only in this component: it's gone from the server.
  const [revealed, setRevealed] = useState<PasteResponse | null>(null);

  const query = useQuery<PasteResponse, ApiError>({
    queryKey: queryKeys.paste(id),
    queryFn: ({ signal }) => api.paste(id, signal),
    staleTime: Number.POSITIVE_INFINITY,
    enabled: !revealed,
  });

  const open = useMutation<PasteResponse, ApiError>({
    mutationFn: () => api.openPaste(id),
    onSuccess: setRevealed,
  });

  if (query.isPending && !revealed) {
    return <p className="type-body-sm text-text-2">Loading paste</p>;
  }
  if ((query.error?.status === 404 || open.error?.status === 404) && !revealed) {
    return <Gone />;
  }
  if (query.error && !revealed) {
    return (
      <Alert status="fail">
        <AlertTitle>Could not load this paste</AlertTitle>
        <AlertDescription>{query.error.message}</AlertDescription>
      </Alert>
    );
  }

  const paste = revealed ?? (query.data as PasteResponse);
  if (paste.content === null) {
    return <SealedPaste paste={paste} onOpen={() => open.mutate()} opening={open.isPending} />;
  }
  return (
    <PasteView
      paste={paste as PasteResponse & { content: string }}
      burned={!!revealed && paste.burnAfterRead && !paste.isOwner}
      justCreated={justCreated}
    />
  );
}

function Gone() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Paste not found</EmptyTitle>
        <EmptyDescription>
          It never existed, it expired, or it burned after someone read it.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Link to="/new" className={buttonVariants({ variant: "secondary" })}>
          Create a paste
        </Link>
      </EmptyContent>
    </Empty>
  );
}

/** The confirm screen. Keeps link-preview bots, which only GET, from burning the paste. */
function SealedPaste({
  paste,
  onOpen,
  opening,
}: {
  paste: PasteResponse;
  onOpen: () => void;
  opening: boolean;
}) {
  return (
    <div className="mx-auto max-w-120 space-y-4 py-8">
      <h1 className="type-title">{paste.title || "Untitled paste"}</h1>
      <Frame aria-label="Self-destructing paste">
        <FrameHeader>
          <FrameTitle>This paste will self-destruct</FrameTitle>
        </FrameHeader>
        <FrameBody>
          <p className="type-body-sm text-text-2">
            It can be read once. Opening it deletes it from the server, so copy anything you need
            before you leave the page.
          </p>
        </FrameBody>
        <FrameFooter>
          <Button className="ml-auto" onClick={onOpen} pending={opening}>
            Open and destroy
          </Button>
        </FrameFooter>
      </Frame>
    </div>
  );
}

function PasteView({
  paste,
  burned,
  justCreated,
}: {
  paste: PasteResponse & { content: string };
  burned: boolean;
  justCreated: boolean;
}) {
  const link = `${location.origin}/p/${paste.id}`;
  const lines = paste.content.split("\n").length;
  return (
    <div className="space-y-4">
      <h1 className="type-title break-words">{paste.title || "Untitled paste"}</h1>

      {burned && (
        <Alert status="warn" announce>
          <AlertTitle>This paste is gone from the server</AlertTitle>
          <AlertDescription>
            You are seeing the only copy. Copy it before you leave.
          </AlertDescription>
        </Alert>
      )}
      {justCreated && paste.burnAfterRead && (
        <Alert status="neutral">
          <AlertTitle>Share the link, not this page</AlertTitle>
          <AlertDescription>
            The first person to open it destroys it.{" "}
            {paste.isOwner ? "You can still view it while signed in." : "Including you."}
          </AlertDescription>
        </Alert>
      )}

      <Frame aria-label="Paste">
        <FrameHeader>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Tag>{languageName(paste.language)}</Tag>
            <Tag variant="outline">{paste.visibility}</Tag>
            {paste.burnAfterRead && <Tag variant="warn">Burn after reading</Tag>}
          </div>
          <FrameActions>
            <CopyButton value={paste.content} label="paste content" showLabel />
            {!burned && (
              <a
                href={`/raw/${paste.id}`}
                className={buttonVariants({ variant: "ghost", size: "sm" })}
                target="_blank"
                rel="noreferrer"
              >
                Raw
              </a>
            )}
          </FrameActions>
        </FrameHeader>
        <FrameBody padding="none">
          <CodeView code={paste.content} language={paste.language} />
        </FrameBody>
        <FrameFooter>
          <FrameMeta>
            {lines} {lines === 1 ? "line" : "lines"} · {paste.views}{" "}
            {paste.views === 1 ? "view" : "views"}
            {paste.expiresAt && ` · ${timeLeft(paste.expiresAt)}`}
          </FrameMeta>
          <div className="ml-auto flex items-center gap-2">
            {!burned && (
              <span className="flex min-w-0 items-center gap-1">
                <span className="type-code-sm truncate text-text-2 max-sm:hidden">{link}</span>
                <CopyButton value={link} label="link" />
              </span>
            )}
            {paste.isOwner && <DeletePaste id={paste.id} />}
          </div>
        </FrameFooter>
      </Frame>
    </div>
  );
}

function DeletePaste({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Delete paste
      </Button>
      <Dialog role="alertdialog" open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete paste</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogDescription>
              This removes it for everyone with the link. It can't be undone.
            </DialogDescription>
          </DialogBody>
          <DialogFooter>
            <DialogClose>Keep paste</DialogClose>
            <DialogAction
              variant="destructive"
              onAction={async () => {
                await api.deletePaste(id);
                qc.removeQueries({ queryKey: queryKeys.paste(id) });
                qc.invalidateQueries({ queryKey: queryKeys.myPastes });
                toast.success("Paste deleted");
                navigate("/new", { replace: true });
              }}
            >
              Delete paste
            </DialogAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
