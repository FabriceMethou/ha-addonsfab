// Categories Page - Transaction Types and Subtypes Management
import PageHeader from "../components/PageHeader";
import { useState } from 'react';
import { SPECIAL_ENTRIES } from '../components/Refunds';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
} from 'lucide-react';
import {
  Button,
  Card,
  Tabs,
  TabsList,
  TabsTrigger,
  CategoriesSkeleton,
} from '../components/shadcn';
import { categoriesAPI } from '../services/api';
import { useToast } from '../contexts/ToastContext';
import CategoryRules from '../components/CategoryRules';
import CategoryList from '../components/categories/CategoryList';
import CategoryDialog from '../components/categories/CategoryDialog';
import SubcategoryDialog from '../components/categories/SubcategoryDialog';
import ConfirmDialog from "../components/ConfirmDialog";
import { MoveLinesDialog, useCategoryHierarchy } from "../components/categories/shared";


export default function CategoriesPage() {
  const toast = useToast();
  // The windows: undefined (category) or null (subcategory) while closed.
  const [editingType, setEditingType] = useState<any>(undefined);
  const [subtypeTarget, setSubtypeTarget] = useState<{ category: any; subtype: any | null } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [filterTab, setFilterTab] = useState<number | string>(0);


  const queryClient = useQueryClient();
  // The subcategory whose lines entered by hand are being moved.
  const [movingFrom, setMovingFrom] = useState<{ category: any; subtype: any } | null>(null);

  const { data: categoriesData, isLoading: categoriesLoading } = useCategoryHierarchy();

  // Delete type mutation
  const deleteTypeMutation = useMutation({
    mutationFn: (id: number) => categoriesAPI.deleteType(id),
    onMutate: async (deletedId: number) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ['categories-hierarchy'] });

      // Snapshot the previous value
      const previousCategories = queryClient.getQueryData(['categories-hierarchy']);

      // Optimistically remove from the list
      queryClient.setQueryData(['categories-hierarchy'], (old: any[] | undefined) => {
        if (!old) return old;
        return old.filter((c: any) => c.id !== deletedId);
      });

      // Close UI elements immediately for better UX
      setDeleteConfirm(null);

      // Return context with the previous value
      return { previousCategories };
    },
    onError: (error: any, _deletedId, context) => {
      // Rollback to previous state on error
      if (context?.previousCategories) {
        queryClient.setQueryData(['categories-hierarchy'], context.previousCategories);
      }
      console.error('Failed to delete category:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to delete category: ${errorMessage}`);
    },
    onSuccess: () => {
      toast.success('Category deleted successfully!');
    },
    onSettled: () => {
      // Always refetch after error or success to ensure data consistency
      queryClient.invalidateQueries({ queryKey: ['categories-hierarchy'] });
    },
  });

  // Delete subtype mutation
  const deleteSubtypeMutation = useMutation({
    mutationFn: (id: number) => categoriesAPI.deleteSubtype(id),
    onMutate: async (deletedId: number) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ['categories-hierarchy'] });

      // Snapshot the previous value
      const previousCategories = queryClient.getQueryData(['categories-hierarchy']);

      // Optimistically remove the subtype from its parent category
      queryClient.setQueryData(['categories-hierarchy'], (old: any[] | undefined) => {
        if (!old) return old;
        return old.map((category: any) => ({
          ...category,
          subtypes: category.subtypes?.filter((s: any) => s.id !== deletedId) || [],
        }));
      });

      // Close UI elements immediately for better UX
      setDeleteConfirm(null);

      // Return context with the previous value
      return { previousCategories };
    },
    onError: (error: any, _deletedId, context) => {
      // Rollback to previous state on error
      if (context?.previousCategories) {
        queryClient.setQueryData(['categories-hierarchy'], context.previousCategories);
      }
      console.error('Failed to delete subcategory:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to delete subcategory: ${errorMessage}`);
    },
    onSuccess: () => {
      toast.success('Subcategory deleted successfully!');
    },
    onSettled: () => {
      // Always refetch after error or success to ensure data consistency
      queryClient.invalidateQueries({ queryKey: ['categories-hierarchy'] });
    },
  });

  // Filter categories based on selected tab
  const filteredCategories = categoriesData?.filter((cat: any) => {
    if (filterTab === 0) return true; // All
    if (filterTab === 1) return cat.category === 'expense';
    if (filterTab === 2) return cat.category === 'income';
    if (filterTab === 3) return cat.category === 'transfer';
    return true;
  }) || [];

  const handleDeleteType = (type: any) => {
    const subtypeCount = type.subtypes?.length || 0;
    setDeleteConfirm({
      type: 'category',
      item: type,
      warning: subtypeCount > 0 ? `This category has ${subtypeCount} subcategories. Deleting it will also delete all subcategories.` : null,
    });
  };

  const handleDeleteSubtype = (subtype: any) => {
    setDeleteConfirm({
      type: 'subcategory',
      item: subtype,
    });
  };

  const handleConfirmDelete = () => {
    if (deleteConfirm.type === 'category') {
      deleteTypeMutation.mutate(deleteConfirm.item.id);
    } else if (deleteConfirm.type === 'subcategory') {
      deleteSubtypeMutation.mutate(deleteConfirm.item.id);
    }
  };

  if (categoriesLoading) {
    return <CategoriesSkeleton />;
  }

  // Calculate statistics
  const totalTypes = categoriesData?.length || 0;
  const totalSubtypes = categoriesData?.reduce((sum: number, cat: any) => sum + (cat.subtypes?.length || 0), 0) || 0;
  const expenseCount = categoriesData?.filter((c: any) => c.category === 'expense').length || 0;
  const incomeCount = categoriesData?.filter((c: any) => c.category === 'income').length || 0;
  const transferCount = categoriesData?.filter((c: any) => c.category === 'transfer').length || 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories"
        description={`${totalTypes} categor${totalTypes !== 1 ? 'ies' : 'y'}, ${totalSubtypes} subcategor${totalSubtypes !== 1 ? 'ies' : 'y'}`}
        actions={
          <Button
            onClick={() => setEditingType(null)}
          >
            <Plus className="h-4 w-4 mr-2" />
            Add category
          </Button>
        }
      />

      {/* Which kind of category to show; the counts are on the tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <Tabs value={filterTab} onValueChange={setFilterTab}>
          <TabsList>
            <TabsTrigger value={0}>All ({totalTypes})</TabsTrigger>
            <TabsTrigger value={1}>Expense ({expenseCount})</TabsTrigger>
            <TabsTrigger value={2}>Income ({incomeCount})</TabsTrigger>
            <TabsTrigger value={3}>Transfer ({transferCount})</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Categories List */}
      <CategoryList
        filterTab={filterTab}
        categories={filteredCategories}
        onAddCategory={() => setEditingType(null)}
        onEditCategory={setEditingType}
        onDeleteCategory={handleDeleteType}
        onAddSubtype={(category) => setSubtypeTarget({ category, subtype: null })}
        onEditSubtype={(category, subtype) => setSubtypeTarget({ category, subtype })}
        onDeleteSubtype={handleDeleteSubtype}
        onMoveLines={(category, subtype) => setMovingFrom({ category, subtype })}
      />

      {/* Special entries of the transaction form: modes, not editable categories */}
      {filterTab === 0 && (
        <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
          <h3 className="text-lg font-semibold text-foreground mb-1">Special</h3>
          <p className="text-sm text-foreground-muted mb-4">
            Offered at the bottom of the category list when adding a transaction.
            They switch the form into a mode, so they cannot be edited or deleted here.
          </p>
          <ul className="space-y-3 text-sm">
            {SPECIAL_ENTRIES.map((e) => (
              <li key={e.value}>
                <span className="font-medium text-foreground">{e.label}</span>
                <span className="text-foreground-muted"> — {e.description}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Rules: which shop goes to which subcategory */}
      <CategoryRules categories={categoriesData || []} />

      {/* Add/Edit Type Dialog */}
      <CategoryDialog editingType={editingType} onClose={() => setEditingType(undefined)} />

      {/* Add/Edit Subtype Dialog */}
      <SubcategoryDialog target={subtypeTarget} onClose={() => setSubtypeTarget(null)} />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title={`Delete this ${deleteConfirm?.type ?? "category"}?`}
        description={deleteConfirm && `"${deleteConfirm.item?.name}" is deleted.`}
        onConfirm={handleConfirmDelete}
        pending={deleteTypeMutation.isPending || deleteSubtypeMutation.isPending}
        size="sm"
      >
        {deleteConfirm?.warning && (
          <p className="rounded-lg border border-error/20 bg-error/10 p-4 text-sm text-error">
            {deleteConfirm.warning}
          </p>
        )}
      </ConfirmDialog>
      <MoveLinesDialog
        from={movingFrom}
        categories={categoriesData || []}
        onClose={() => setMovingFrom(null)}
      />
    </div>
  );
}
