import { Plus, Pencil, Trash2, Tag, CornerDownRight, ArrowRightLeft, Info } from "lucide-react";
import { Button, Card, Badge, Accordion, AccordionItem, AccordionTrigger, AccordionContent, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../shadcn";
import { ManagedBadge } from "./shared";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function CategoryList(props: any) {
  const { filterTab, filteredCategories, getCategoryBadgeVariant, getCategoryIcon, handleAddSubtype, handleDeleteSubtype, handleDeleteType, handleEditSubtype, handleEditType, resetTypeForm, setEditingType, setMovingFrom, setTypeDialog } = props;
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
                          <Badge variant={getCategoryBadgeVariant(category.category)} size="sm">
                            {getCategoryIcon(category.category)}
                            <span className="ml-1">{category.category || 'expense'}</span>
                          </Badge>
                          <span className="text-xs text-foreground-muted">
                            {category.subtypes?.length || 0} subcategor{(category.subtypes?.length || 0) !== 1 ? 'ies' : 'y'}
                            {' · '}
                            {category.transaction_count || 0} line{category.transaction_count !== 1 ? 's' : ''}
                          </span>
                          {category.app_managed && <ManagedBadge />}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEditType(category)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      {!category.app_managed && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteType(category)}
                          className="text-error hover:text-error"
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
                        onClick={() => handleAddSubtype(category)}
                      >
                        <Plus className="h-4 w-4 mr-2" />
                        Add Subcategory
                      </Button>
                    </div>

                    {category.subtypes && category.subtypes.length > 0 ? (
                      <div className="rounded-lg border border-border overflow-hidden">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Subcategory Name</TableHead>
                              <TableHead className="text-right">Lines</TableHead>
                              <TableHead className="text-right">Actions</TableHead>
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
                                      onClick={() => setMovingFrom({ category, subtype })}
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
                                        onClick={() => handleEditSubtype(category, subtype)}
                                        title="Rename, or move to another category"
                                      >
                                        <Pencil className="h-4 w-4" />
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleDeleteSubtype(subtype)}
                                        className="text-error hover:text-error"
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
                      <div className="flex items-center gap-2 p-4 rounded-lg bg-info/10 text-info">
                        <Info className="h-5 w-5" />
                        <p className="text-sm">No subcategories yet. Click "Add Subcategory" to create one.</p>
                      </div>
                    )}
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        ) : (
          <div className="flex flex-col items-center justify-center min-h-[300px]">
            <Tag className="h-20 w-20 text-foreground-muted mb-4 opacity-50" />
            <h2 className="text-xl font-semibold text-foreground-muted mb-2">
              No Categories Found
            </h2>
            <p className="text-sm text-foreground-muted mb-6">
              {filterTab !== 0 ? 'Try adjusting your filters or create a new category' : 'Create your first category to organize transactions'}
            </p>
            <Button
              onClick={() => {
                setEditingType(null);
                resetTypeForm();
                setTypeDialog(true);
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              Create Category
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
