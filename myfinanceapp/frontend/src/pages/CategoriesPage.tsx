// Categories Page - Transaction Types and Subtypes Management
import { useState } from 'react';
import { SPECIAL_ENTRIES } from '../components/Refunds';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Tag,
  FolderOpen,
  TrendingUp,
  TrendingDown,
  ArrowRightLeft,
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
import DeleteCategoryDialog from '../components/categories/DeleteCategoryDialog';
import { CategoryFormData, SubtypeFormData, KPICard, MoveLinesDialog } from "../components/categories/shared";


export default function CategoriesPage() {
  const toast = useToast();
  const [typeDialog, setTypeDialog] = useState(false);
  const [subtypeDialog, setSubtypeDialog] = useState(false);
  const [editingType, setEditingType] = useState<any>(null);
  const [editingSubtype, setEditingSubtype] = useState<any>(null);
  const [selectedTypeForSubtype, setSelectedTypeForSubtype] = useState<any>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
  const [filterTab, setFilterTab] = useState<number | string>(0);

  const [typeForm, setTypeForm] = useState<CategoryFormData>({
    name: '',
    category: 'expense',
    icon: '',
    color: '#3b82f6',
  });

  const [subtypeForm, setSubtypeForm] = useState<SubtypeFormData>({
    name: '',
    type_id: 0,
  });

  const queryClient = useQueryClient();
  // The subcategory whose lines entered by hand are being moved.
  const [movingFrom, setMovingFrom] = useState<{ category: any; subtype: any } | null>(null);

  // Fetch categories hierarchy
  const { data: categoriesData, isLoading: categoriesLoading } = useQuery({
    queryKey: ['categories-hierarchy'],
    queryFn: async () => {
      const response = await categoriesAPI.getHierarchy();
      return response.data.categories;
    },
    staleTime: 30 * 60 * 1000,
  });

  // Create type mutation
  const createTypeMutation = useMutation({
    mutationFn: (data: any) => categoriesAPI.createType(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories-hierarchy'] });
      setTypeDialog(false);
      resetTypeForm();
      toast.success('Category created successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to create category:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to create category: ${errorMessage}`);
    },
  });

  // Update type mutation
  const updateTypeMutation = useMutation({
    mutationFn: ({ id, data }: any) => categoriesAPI.updateType(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories-hierarchy'] });
      setTypeDialog(false);
      resetTypeForm();
      setEditingType(null);
      toast.success('Category updated successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to update category:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to update category: ${errorMessage}`);
    },
  });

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

  // Create subtype mutation
  const createSubtypeMutation = useMutation({
    mutationFn: (data: any) => categoriesAPI.createSubtype(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories-hierarchy'] });
      setSubtypeDialog(false);
      resetSubtypeForm();
      toast.success('Subcategory created successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to create subcategory:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to create subcategory: ${errorMessage}`);
    },
  });

  // Update subtype mutation
  const updateSubtypeMutation = useMutation({
    mutationFn: ({ id, data }: any) => categoriesAPI.updateSubtype(id, data),
    onSuccess: () => {
      // Moved to another category, its lines move too: totals change.
      queryClient.invalidateQueries();
      setSubtypeDialog(false);
      resetSubtypeForm();
      setEditingSubtype(null);
      toast.success('Subcategory updated successfully!');
    },
    onError: (error: any) => {
      console.error('Failed to update subcategory:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to update subcategory: ${errorMessage}`);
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

  const resetTypeForm = () => {
    setTypeForm({ name: '', category: 'expense', icon: '', color: '#3b82f6' });
  };

  const resetSubtypeForm = () => {
    setSubtypeForm({ name: '', type_id: 0 });
  };

  const handleEditType = (type: any) => {
    setEditingType(type);
    setTypeForm({
      name: type.name,
      category: type.category || 'expense',
      icon: type.icon || '',
      color: type.color || '#3b82f6',
    });
    setTypeDialog(true);
  };

  const handleSubmitType = () => {
    const data = {
      name: typeForm.name,
      category: typeForm.category,
      icon: typeForm.icon || null,
      color: typeForm.color,
    };

    if (editingType) {
      updateTypeMutation.mutate({ id: editingType.id, data });
    } else {
      createTypeMutation.mutate(data);
    }
  };

  // Helper to get classification icon
  const getCategoryIcon = (category: string) => {
    switch (category) {
      case 'income':
        return <TrendingUp className="h-4 w-4 text-success" />;
      case 'expense':
        return <TrendingDown className="h-4 w-4 text-error" />;
      case 'transfer':
        return <ArrowRightLeft className="h-4 w-4 text-info" />;
      default:
        return <Tag className="h-4 w-4 text-primary" />;
    }
  };

  // Helper to get badge variant
  const getCategoryBadgeVariant = (category: string): 'success' | 'destructive' | 'info' | 'default' => {
    switch (category) {
      case 'income':
        return 'success';
      case 'expense':
        return 'destructive';
      case 'transfer':
        return 'info';
      default:
        return 'default';
    }
  };

  // Filter categories based on selected tab
  const filteredCategories = categoriesData?.filter((cat: any) => {
    if (filterTab === 0) return true; // All
    if (filterTab === 1) return cat.category === 'expense';
    if (filterTab === 2) return cat.category === 'income';
    if (filterTab === 3) return cat.category === 'transfer';
    return true;
  }) || [];

  const handleAddSubtype = (type: any) => {
    setSelectedTypeForSubtype(type);
    setEditingSubtype(null);
    setSubtypeForm({ name: '', type_id: type.id });
    setSubtypeDialog(true);
  };

  const handleEditSubtype = (type: any, subtype: any) => {
    setSelectedTypeForSubtype(type);
    setEditingSubtype(subtype);
    setSubtypeForm({
      name: subtype.name,
      type_id: type.id,
    });
    setSubtypeDialog(true);
  };

  const handleSubmitSubtype = () => {
    const data = {
      name: subtypeForm.name,
      type_id: subtypeForm.type_id,
    };

    if (editingSubtype) {
      updateSubtypeMutation.mutate({ id: editingSubtype.id, data });
    } else {
      createSubtypeMutation.mutate(data);
    }
  };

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
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground mb-2">Transaction Categories</h1>
        <p className="text-foreground-muted">
          {totalTypes} categor{totalTypes !== 1 ? 'ies' : 'y'}, {totalSubtypes} subcategor{totalSubtypes !== 1 ? 'ies' : 'y'} • Organize your transactions
        </p>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
        <KPICard
          title="Total Categories"
          value={totalTypes.toString()}
          icon={<FolderOpen size={24} className="text-blue-500" />}
          iconColor="bg-blue-500"
          loading={categoriesLoading}
        />
        <KPICard
          title="Expenses"
          value={expenseCount.toString()}
          icon={<TrendingDown size={24} className="text-rose-500" />}
          iconColor="bg-rose-500"
          loading={categoriesLoading}
        />
        <KPICard
          title="Income"
          value={incomeCount.toString()}
          icon={<TrendingUp size={24} className="text-emerald-500" />}
          iconColor="bg-emerald-500"
          loading={categoriesLoading}
        />
        <KPICard
          title="Transfers"
          value={transferCount.toString()}
          icon={<ArrowRightLeft size={24} className="text-cyan-500" />}
          iconColor="bg-cyan-500"
          loading={categoriesLoading}
        />
      </div>

      {/* Action Bar and Filter Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <Tabs value={filterTab} onValueChange={setFilterTab}>
          <TabsList>
            <TabsTrigger value={0}>All ({totalTypes})</TabsTrigger>
            <TabsTrigger value={1}>Expense ({expenseCount})</TabsTrigger>
            <TabsTrigger value={2}>Income ({incomeCount})</TabsTrigger>
            <TabsTrigger value={3}>Transfer ({transferCount})</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button
          onClick={() => {
            setEditingType(null);
            resetTypeForm();
            setTypeDialog(true);
          }}
        >
          <Plus className="h-4 w-4 mr-2" />
          Add Category
        </Button>
      </div>

      {/* Categories List */}
      <CategoryList
        filterTab={filterTab}
        filteredCategories={filteredCategories}
        getCategoryBadgeVariant={getCategoryBadgeVariant}
        getCategoryIcon={getCategoryIcon}
        handleAddSubtype={handleAddSubtype}
        handleDeleteSubtype={handleDeleteSubtype}
        handleDeleteType={handleDeleteType}
        handleEditSubtype={handleEditSubtype}
        handleEditType={handleEditType}
        resetTypeForm={resetTypeForm}
        setEditingType={setEditingType}
        setMovingFrom={setMovingFrom}
        setTypeDialog={setTypeDialog}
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
      <CategoryDialog
        createTypeMutation={createTypeMutation}
        editingType={editingType}
        getCategoryBadgeVariant={getCategoryBadgeVariant}
        handleSubmitType={handleSubmitType}
        setTypeDialog={setTypeDialog}
        setTypeForm={setTypeForm}
        typeDialog={typeDialog}
        typeForm={typeForm}
        updateTypeMutation={updateTypeMutation}
      />

      {/* Add/Edit Subtype Dialog */}
      <SubcategoryDialog
        categoriesData={categoriesData}
        createSubtypeMutation={createSubtypeMutation}
        editingSubtype={editingSubtype}
        handleSubmitSubtype={handleSubmitSubtype}
        selectedTypeForSubtype={selectedTypeForSubtype}
        setSubtypeDialog={setSubtypeDialog}
        setSubtypeForm={setSubtypeForm}
        subtypeDialog={subtypeDialog}
        subtypeForm={subtypeForm}
        updateSubtypeMutation={updateSubtypeMutation}
      />

      {/* Delete Confirmation Dialog */}
      <DeleteCategoryDialog
        deleteConfirm={deleteConfirm}
        deleteSubtypeMutation={deleteSubtypeMutation}
        deleteTypeMutation={deleteTypeMutation}
        handleConfirmDelete={handleConfirmDelete}
        setDeleteConfirm={setDeleteConfirm}
      />
      <MoveLinesDialog
        from={movingFrom}
        categories={categoriesData || []}
        onClose={() => setMovingFrom(null)}
      />
    </div>
  );
}
