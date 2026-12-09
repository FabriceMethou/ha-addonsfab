import { Tag, TrendingUp, TrendingDown, ArrowRightLeft } from "lucide-react";
import { Button, Input, Label, Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, FormField } from "../shadcn";
import { ColorPicker, IconPicker } from "../IconColorPickers";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function CategoryDialog(props: any) {
  const { createTypeMutation, editingType, handleSubmitType, setTypeDialog, setTypeForm, typeDialog, typeForm, updateTypeMutation } = props;
  return (
    <>
      <Dialog open={typeDialog} onOpenChange={setTypeDialog}>
        <DialogContent size="md" className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingType ? 'Edit category' : 'Add a category'}</DialogTitle>
            <DialogDescription>
              {editingType ? 'Update the category details below.' : 'Fill in the details for your new category.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <FormField
              label="Name"
              htmlFor="categoryName"
              required
              helperText={
                editingType?.app_managed
                  ? 'Managed by the app: only its icon and colour can change.'
                  : 'What you will pick when adding a transaction, e.g. Food, Transport'
              }
            >
              <Input
                id="categoryName"
                value={typeForm.name}
                onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })}
                placeholder="e.g. Food"
                disabled={!!editingType?.app_managed}
              />
            </FormField>

            <FormField
              label="It counts as"
              htmlFor="category-classification"
              helperText={
                typeForm.category === 'transfer'
                  ? 'For money that is yours either way: moved between your accounts, work expenses paid back, money borrowed. It changes your balance but never counts as income or spending.'
                  : typeForm.category === 'income'
                    ? 'Money you earn: salary, gifts, interest…'
                    : 'Money you spend'
              }
            >
              <Select
                value={typeForm.category}
                onValueChange={(value) => setTypeForm({ ...typeForm, category: value })}
                disabled={!!editingType?.app_managed}
              >
                <SelectTrigger id="category-classification">
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="expense">
                    <div className="flex items-center gap-2">
                      <TrendingDown className="h-4 w-4 text-error" />
                      Spending
                    </div>
                  </SelectItem>
                  <SelectItem value="income">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-success" />
                      Income
                    </div>
                  </SelectItem>
                  <SelectItem value="transfer">
                    <div className="flex items-center gap-2">
                      <ArrowRightLeft className="h-4 w-4 text-info" />
                      Neither income nor spending
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="Icon" helperText="Search a word, or pick in the groups">
              <IconPicker
                value={typeForm.icon}
                onChange={(icon) => setTypeForm({ ...typeForm, icon })}
              />
            </FormField>

            <FormField
              label="Colour"
              helperText="Move along the bar: the square shows the colour under the cursor; click to keep it"
            >
              <ColorPicker
                value={typeForm.color}
                onChange={(color) => setTypeForm({ ...typeForm, color })}
              />
            </FormField>

            {/* Preview */}
            <div className="space-y-2">
              <Label>Preview</Label>
              <div className="flex items-center gap-3 p-4 rounded-lg bg-surface">
                <div
                  className="w-10 h-10 rounded-lg flex items-center justify-center text-white text-xl"
                  style={{ backgroundColor: typeForm.color }}
                >
                  {typeForm.icon || <Tag className="h-5 w-5 text-white" />}
                </div>
                <div>
                  <p className="font-semibold text-foreground">
                    {typeForm.name || 'Category name'}
                  </p>
                  <p className="text-xs text-foreground-muted">
                    {{ income: 'Income', transfer: 'Transfer' }[typeForm.category as string] || 'Expense'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setTypeDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitType}
              loading={createTypeMutation.isPending || updateTypeMutation.isPending}
              disabled={!typeForm.name}
            >
              {editingType ? 'Save' : 'Add category'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
