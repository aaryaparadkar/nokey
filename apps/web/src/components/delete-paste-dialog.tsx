import { useQueryClient } from "@tanstack/react-query";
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
import { toast } from "@/components/sodium/ui/toast";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query";

/** Confirm, delete, then clear the paste from every cache. Controlled: the caller owns `open`. */
export function DeletePasteDialog({
  id,
  open,
  onOpenChange,
  onDeleted,
}: {
  id: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}) {
  const qc = useQueryClient();
  return (
    <Dialog role="alertdialog" open={open} onOpenChange={onOpenChange}>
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
              if (!id) return;
              await api.deletePaste(id);
              qc.removeQueries({ queryKey: queryKeys.paste(id) });
              await qc.invalidateQueries({ queryKey: queryKeys.myPastes });
              toast.success("Paste deleted");
              onDeleted?.();
            }}
          >
            Delete paste
          </DialogAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
