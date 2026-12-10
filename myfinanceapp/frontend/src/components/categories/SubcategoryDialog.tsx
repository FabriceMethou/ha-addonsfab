import { Button, Input, Label, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, FormField } from "../shadcn";
import { APP_ONLY_CATEGORIES } from "./shared";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { categoriesAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";
import { errorText, useCategoryHierarchy, type SubtypeFormData } from "./shared";

/** The window that adds a subcategory to a category, or edits one (which can
 * move it, with its lines, to another category). `target`: null while closed. */
export default function SubcategoryDialog({
  target,
  onClose,
}: {
  target: { category: any; subtype: any | null } | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: categoriesData } = useCategoryHierarchy();
  const selectedTypeForSubtype = target?.category ?? null;
  const editingSubtype = target?.subtype ?? null;
  const [subtypeForm, setSubtypeForm] = useState<SubtypeFormData>({ name: '', type_id: 0 });
  useEffect(() => {
    if (target) setSubtypeForm({ name: target.subtype?.name ?? '', type_id: target.category.id });
  }, [target]);
  const createSubtypeMutation = useMutation({
    mutationFn: (data: any) => categoriesAPI.createSubtype(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories-hierarchy'] });
      onClose();
      toast.success('Subcategory created successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to create subcategory:', error);
      toast.error(`Failed to create subcategory: ${errorText(error)}`);
    },
  });
  const updateSubtypeMutation = useMutation({
    mutationFn: ({ id, data }: any) => categoriesAPI.updateSubtype(id, data),
    onSuccess: () => {
      // Moved to another category, its lines move too: totals change.
      queryClient.invalidateQueries();
      onClose();
      toast.success('Subcategory updated successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to update subcategory:', error);
      toast.error(`Failed to update subcategory: ${errorText(error)}`);
    },
  });
  const handleSubmitSubtype = () => {
    const data = { name: subtypeForm.name, type_id: subtypeForm.type_id };
    if (editingSubtype) updateSubtypeMutation.mutate({ id: editingSubtype.id, data });
    else createSubtypeMutation.mutate(data);
  };

  return (
    <>
      <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              {editingSubtype ? 'Edit subcategory' : 'Add a subcategory'}
            </DialogTitle>
            {selectedTypeForSubtype && (
              <DialogDescription>
                in {selectedTypeForSubtype.name}
              </DialogDescription>
            )}
          </DialogHeader>

          <div className="py-4">
            <FormField
              label="Name"
              htmlFor="subtypeName"
              required
              helperText="The finer choice inside the category, e.g. Groceries in Food"
            >
              <Input
                id="subtypeName"
                value={subtypeForm.name}
                onChange={(e) => setSubtypeForm({ ...subtypeForm, name: e.target.value })}
                placeholder="e.g. Groceries"
              />
            </FormField>
            {editingSubtype && (
              <div className="space-y-2 mt-4">
                <Label htmlFor="subtypeCategory">Category</Label>
                <Select
                  value={String(subtypeForm.type_id)}
                  onValueChange={(value) =>
                    setSubtypeForm({ ...subtypeForm, type_id: Number(value) })
                  }
                >
                  <SelectTrigger id="subtypeCategory">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(categoriesData || [])
                      .filter((c: any) => !APP_ONLY_CATEGORIES.includes(c.name))
                      .map((c: any) => (
                        <SelectItem key={c.id} value={String(c.id)}>
                          {c.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-foreground-muted">
                  Its {editingSubtype.transaction_count || 0} line
                  {editingSubtype.transaction_count !== 1 ? 's' : ''} go with it.
                </p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitSubtype}
              loading={createSubtypeMutation.isPending || updateSubtypeMutation.isPending}
              disabled={!subtypeForm.name}
            >
              {editingSubtype ? 'Save' : 'Add subcategory'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
