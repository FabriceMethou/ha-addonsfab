// The Banks and Owners tabs of the Accounts page: a list of names, each
// added, renamed, or deleted while no account uses it.
import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Edit2, Plus, Trash2, type LucideIcon } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../shadcn";
import ConfirmDialog from "../ConfirmDialog";
import { useToast } from "../../contexts/ToastContext";

type Item = { id: number; name: string };

export type NamesKind = {
  /** "bank" or "owner", as said on screen. */
  noun: string;
  /** Its list's cache key, and the others a change shows in. */
  queryKey: string;
  alsoRefresh: string[];
  create: (data: { name: string }) => Promise<unknown>;
  update: (id: number, data: { name: string }) => Promise<unknown>;
  remove: (id: number) => Promise<unknown>;
  placeholder: string;
  addHint: string;
  icon: LucideIcon;
};

export default function NamesTab({
  kind,
  items,
  accountCount,
  extra,
}: {
  kind: NamesKind;
  items: Item[] | undefined;
  accountCount: (item: Item) => number;
  /** One more column, e.g. an owner's total balance. */
  extra?: { title: string; value: (item: Item) => ReactNode };
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  // null: closed; {} : adding; an item: renaming it.
  const [editing, setEditing] = useState<Partial<Item> | null>(null);
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState<Item | null>(null);
  const { noun, icon: Icon } = kind;
  const Noun = noun[0].toUpperCase() + noun.slice(1);

  const refresh = () =>
    [kind.queryKey, ...kind.alsoRefresh].forEach((key) =>
      queryClient.invalidateQueries({ queryKey: [key] }),
    );
  const failed = (what: string) => (error: any) =>
    toast.error(`Could not ${what} the ${noun}: ${error.response?.data?.detail || error.message}`);

  const save = useMutation({
    mutationFn: () =>
      editing?.id ? kind.update(editing.id, { name: name.trim() }) : kind.create({ name: name.trim() }),
    onSuccess: () => {
      toast.success(editing?.id ? `${Noun} renamed` : `${Noun} added`);
      setEditing(null);
    },
    onError: failed("save"),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: number) => kind.remove(id),
    onSuccess: () => {
      toast.success(`${Noun} deleted`);
      setDeleting(null);
    },
    onError: failed("delete"),
    onSettled: refresh,
  });

  const open = (item: Partial<Item>) => {
    setName(item.name ?? "");
    setEditing(item);
  };
  const addButton = (
    <Button onClick={() => open({})}>
      <Plus className="w-4 h-4 mr-2" />
      Add {noun}
    </Button>
  );

  return (
    <div className="p-6">
      <div className="flex justify-end mb-4">{addButton}</div>
      <div className="rounded-lg border border-border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{Noun} name</TableHead>
              <TableHead className="text-right">Accounts</TableHead>
              {extra && <TableHead className="text-right">{extra.title}</TableHead>}
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items?.length ? (
              items.map((item) => {
                const used = accountCount(item);
                return (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.name}</TableCell>
                    <TableCell className="text-right">
                      <span className="tabular-nums text-foreground-muted">{used}</span>
                    </TableCell>
                    {extra && (
                      <TableCell className="text-right font-semibold tabular-nums">
                        {extra.value(item)}
                      </TableCell>
                    )}
                    <TableCell className="text-right">
                      <div className="flex gap-1 justify-end">
                        <Button variant="ghost" size="icon" onClick={() => open(item)} title={`Rename ${noun}`}>
                          <Edit2 className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeleting(item)}
                          disabled={used > 0}
                          title={used > 0 ? `Cannot delete a ${noun} with accounts` : `Delete ${noun}`}
                        >
                          <Trash2 className="w-4 h-4 text-foreground-muted hover:text-error" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell colSpan={extra ? 4 : 3} className="text-center py-12">
                  <div className="flex flex-col items-center justify-center gap-4 text-foreground-muted">
                    <Icon className="h-12 w-12 opacity-50" />
                    <p>No {noun}s yet</p>
                    {addButton}
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!editing} onOpenChange={(isOpen) => !isOpen && setEditing(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{editing?.id ? `Rename ${noun}` : `Add ${noun}`}</DialogTitle>
            <DialogDescription>{kind.addHint}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) save.mutate();
            }}
          >
            <div className="py-4">
              <FormField label={`${Noun} name`} required>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind.placeholder} autoFocus />
              </FormField>
            </div>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={save.isPending} disabled={!name.trim()}>
                {editing?.id ? "Save" : "Add"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete this ${noun}?`}
        description={deleting && `"${deleting.name}" is deleted from the list of ${noun}s.`}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        pending={remove.isPending}
        size="sm"
      />
    </div>
  );
}
