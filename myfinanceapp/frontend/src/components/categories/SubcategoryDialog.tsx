import { Button, Input, Label, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, FormField } from "../shadcn";
import { APP_ONLY_CATEGORIES } from "./shared";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function SubcategoryDialog(props: any) {
  const { categoriesData, createSubtypeMutation, editingSubtype, handleSubmitSubtype, selectedTypeForSubtype, setSubtypeDialog, setSubtypeForm, subtypeDialog, subtypeForm, updateSubtypeMutation } = props;
  return (
    <>
      <Dialog open={subtypeDialog} onOpenChange={setSubtypeDialog}>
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
            <Button variant="outline" onClick={() => setSubtypeDialog(false)}>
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
