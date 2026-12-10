import { Plus, Pencil, Trash2, Tag, CornerDownRight, ArrowRightLeft } from "lucide-react";
import { Button, Card, Accordion, AccordionItem, AccordionTrigger, AccordionContent, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../shadcn";
import { ManagedBadge } from "./shared";

export interface CategoryListProps {
  /** 0 all, 1 expense, 2 income, 3 transfer: only for the empty message. */
  filterTab: number | string;
  categories: any[];
  onAddCategory: () => void;
  onEditCategory: (category: any) => void;
  onDeleteCategory: (category: any) => void;
  onAddSubtype: (category: any) => void;
  onEditSubtype: (category: any, subtype: any) => void;
  onDeleteSubtype: (subtype: any) => void;
  onMoveLines: (category: any, subtype: any) => void;
}

/** The categories, each opening on its subcategories. */
export default function CategoryList({
  filterTab,
  categories: filteredCategories,
  onAddCategory,
  onEditCategory,
  onDeleteCategory,
  onAddSubtype,
  onEditSubtype,
  onDeleteSubtype,
  onMoveLines,
}: CategoryListProps) {
  return (
    <>
      <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        {filteredCategories && filteredCategories.length > 0 ? (
          <Accordion>
            {filteredCategories.map((category: any) => (
              <AccordionItem key={category.id}>
                <AccordionTrigger>
                  <div className="flex items-center justify-between w-full pr-4">
                    <div className="flex items-center gap-3">
                      {/* Icon/Emoji with color background */}
                      <div
                        className="w-10 h-10 rounded-lg flex items-center justify-center text-white text-xl"
                        style={{ backgroundColor: category.color || '#3b82f6' }}
                      >
                        {category.icon || <Tag className="h-5 w-5 text-white" />}
                      </div>
                      <div className="text-left">
                        <h3 className="font-semibold text-foreground">
                          {category.name}
                        </h3>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-xs text-foreground-muted">
                            {{ income: 'Income', transfer: 'Transfer' }[category.category as string] || 'Expense'}
                            {' · '}
                            {category.subtypes?.length || 0} subcategor{(category.subtypes?.length || 0) !== 1 ? 'ies' : 'y'}
                            {' · '}
                            {category.transaction_count || 0} line{category.transaction_count !== 1 ? 's' : ''}
                          </span>
                          {category.app_managed && <span className="text-xs text-foreground-muted" aria-hidden>·</span>}
                          {category.app_managed && <ManagedBadge />}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-10 w-10 text-foreground-muted hover:text-foreground"
                        aria-label={`Edit ${category.name}`}
                        title="Edit"
                        onClick={() => onEditCategory(category)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      {!category.app_managed && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onDeleteCategory(category)}
                          aria-label={`Delete ${category.name}`}
                          title="Delete"
                          className="h-10 w-10 text-foreground-muted hover:text-error"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="space-y-4">
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onAddSubtype(category)}
                      >
                        <Plus className="h-4 w-4 mr-2" />
                        Add subcategory
                      </Button>
                    </div>

                    {category.subtypes && category.subtypes.length > 0 ? (
                      <div className="rounded-lg border border-border overflow-hidden">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Subcategory</TableHead>
                              <TableHead className="text-right">Lines</TableHead>
                              <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {category.subtypes.map((subtype: any) => (
                              <TableRow key={subtype.id}>
                                <TableCell>
                                  <div className="flex items-center gap-2">
                                    <CornerDownRight className="h-4 w-4 text-foreground-muted" />
                                    {subtype.name}
                                    {subtype.app_owned && <ManagedBadge />}
                                  </div>
                                </TableCell>
                                <TableCell className="text-right text-sm text-foreground-muted">
                                  {subtype.transaction_count || 0}
                                </TableCell>
                                <TableCell className="text-right">
                                  {/* Lines entered by hand can always move, even
                                      out of one of the app's subcategories. */}
                                  {subtype.manual_count > 0 && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => onMoveLines(category, subtype)}
                                      aria-label={`Move the lines of ${subtype.name}`}
                                      title={`Move its ${subtype.manual_count} line${subtype.manual_count !== 1 ? 's' : ''} entered by hand to another subcategory`}
                                    >
                                      <ArrowRightLeft className="h-4 w-4" />
                                    </Button>
                                  )}
                                  {!subtype.app_owned && (
                                    <>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => onEditSubtype(category, subtype)}
                                        aria-label={`Edit ${subtype.name}`}
                                        title="Rename, or move to another category"
                                      >
                                        <Pencil className="h-4 w-4" />
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => onDeleteSubtype(subtype)}
                                        aria-label={`Delete ${subtype.name}`}
                                        className="text-foreground-muted hover:text-error"
                                        disabled={subtype.transaction_count > 0}
                                        title={
                                          subtype.transaction_count > 0
                                            ? 'Move its lines to another subcategory first'
                                            : 'Delete'
                                        }
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </>
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <p className="text-sm text-foreground-muted">No subcategories yet</p>
                    )}
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        ) : (
          <div className="flex flex-col items-center justify-center min-h-[300px]">
            <Tag className="h-8 w-8 text-foreground-muted mb-3" aria-hidden />
            <h2 className="text-base font-semibold text-foreground mb-1">
              No categories here
            </h2>
            <p className="text-sm text-foreground-muted mb-6">
              {filterTab !== 0 ? 'None of this type yet' : 'Add a category to sort your lines'}
            </p>
            <Button
              onClick={onAddCategory}
            >
              <Plus className="h-4 w-4 mr-2" />
              Add category
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
