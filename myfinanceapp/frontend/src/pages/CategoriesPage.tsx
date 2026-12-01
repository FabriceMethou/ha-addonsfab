// Categories Page - Transaction Types and Subtypes Management
import { useState } from 'react';
import { SPECIAL_ENTRIES } from '../components/Refunds';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Pencil,
  Trash2,
  Tag,
  FolderOpen,
  CornerDownRight,
  TrendingUp,
  TrendingDown,
  ArrowRightLeft,
  AlertTriangle,
  Info,
} from 'lucide-react';
import {
  Button,
  Card,
  Input,
  Label,
  Badge,
  Spinner,
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  Select,
  SelectContent,
  SelectGroup,
  SelectLabel,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  Popover,
  PopoverTrigger,
  PopoverContent,
  CategoriesSkeleton,
} from '../components/shadcn';
import { categoriesAPI } from '../services/api';
import { useToast } from '../contexts/ToastContext';

// Common emoji options for categories
const EMOJI_OPTIONS = [
  '🍔', '🏠', '🚗', '🎮', '🛍️', '⚕️', '📚', '📊', '💰', '📈', '💵', '🔄', '🐷', '💳',
  '✈️', '🎬', '🏋️', '🎵', '🍕', '☕', '🎁', '🔧', '📱', '💻', '🏦', '🛒', '⛽', '🏥',
  '🎓', '👶', '🐕', '🌿', '🎪', '🚌', '🏢', '📝', '🔌', '💡', '🚿', '🧹', '👔', '👗',
];

// Predefined color palette
const COLOR_OPTIONS = [
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DFE6E9', '#A29BFE', '#6C5CE7',
  '#00B894', '#FDCB6E', '#636E72', '#FD79A8', '#E17055', '#74B9FF', '#55EFC4', '#81ECEC',
];

interface CategoryFormData {
  name: string;
  category: string;
  icon: string;
  color: string;
}

interface SubtypeFormData {
  name: string;
  type_id: number;
}

// KPI Card Component
interface KPICardProps {
  title: string;
  value: string;
  icon: React.ReactNode;
  iconColor: string;
  loading?: boolean;
}

function KPICard({ title, value, icon, iconColor, loading }: KPICardProps) {
  return (
    <Card className="relative overflow-hidden p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      {/* Background gradient effect */}
      <div className={`absolute top-0 right-0 w-32 h-32 ${iconColor} opacity-5 blur-3xl rounded-full`} />

      <div className="relative">
        <div className="flex items-start justify-between mb-4">
          <div className={`p-3 rounded-lg ${iconColor} bg-opacity-10`}>
            {icon}
          </div>
        </div>

        <div>
          <p className="text-sm text-foreground-muted mb-1">{title}</p>
          {loading ? (
            <div className="h-8 flex items-center">
              <Spinner className="w-5 h-5" />
            </div>
          ) : (
            <p className="text-2xl font-bold text-foreground">{value}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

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

      {/* Add/Edit Type Dialog */}
      <Dialog open={typeDialog} onOpenChange={setTypeDialog}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{editingType ? 'Edit Category' : 'Create Category'}</DialogTitle>
            <DialogDescription>
              {editingType ? 'Update the category details below.' : 'Fill in the details for your new category.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="categoryName">Category Name</Label>
              <Input
                id="categoryName"
                value={typeForm.name}
                onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })}
                placeholder="e.g., Income, Food, Transport"
                disabled={!!editingType?.app_managed}
              />
              {editingType?.app_managed && (
                <p className="text-xs text-foreground-muted">
                  Managed by the app: only its icon and colour can change.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="category-classification">Classification</Label>
              <Select
                value={typeForm.category}
                onValueChange={(value) => setTypeForm({ ...typeForm, category: value })}
                disabled={!!editingType?.app_managed}
              >
                <SelectTrigger id="category-classification">
                  <SelectValue placeholder="Select classification" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="expense">
                    <div className="flex items-center gap-2">
                      <TrendingDown className="h-4 w-4 text-error" />
                      Expense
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
              {typeForm.category === 'transfer' && (
                <p className="text-xs text-foreground-muted">
                  For money that is yours either way: moved between your accounts,
                  work expenses paid back by your employer, money borrowed. It
                  changes your balance but never counts as income or spending.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Icon (Emoji)</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full h-14 text-2xl">
                      {typeForm.icon || 'Select Icon'}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-72">
                    <p className="text-sm text-foreground-muted mb-2">Select an icon</p>
                    <div className="flex flex-wrap gap-1">
                      {EMOJI_OPTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => setTypeForm({ ...typeForm, icon: emoji })}
                          className={`w-10 h-10 text-xl rounded-md flex items-center justify-center hover:bg-surface-hover ${
                            typeForm.icon === emoji ? 'bg-primary text-white' : 'bg-surface'
                          }`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                    <Button
                      variant="ghost"
                      className="w-full mt-2"
                      onClick={() => setTypeForm({ ...typeForm, icon: '' })}
                    >
                      Clear Icon
                    </Button>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-2">
                <Label>Color</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full h-14">
                      <div
                        className="w-8 h-8 rounded-md mr-2"
                        style={{ backgroundColor: typeForm.color }}
                      />
                      {typeForm.color}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-72">
                    <p className="text-sm text-foreground-muted mb-2">Select a color</p>
                    <div className="flex flex-wrap gap-1">
                      {COLOR_OPTIONS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() => setTypeForm({ ...typeForm, color })}
                          className={`w-10 h-10 rounded-md ${
                            typeForm.color === color ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background' : ''
                          }`}
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                    <div className="mt-3 space-y-2">
                      <Label htmlFor="customColor">Custom Color</Label>
                      <div className="flex gap-2">
                        <div
                          className="w-10 h-10 rounded-md flex-shrink-0"
                          style={{ backgroundColor: typeForm.color }}
                        />
                        <Input
                          id="customColor"
                          value={typeForm.color}
                          onChange={(e) => setTypeForm({ ...typeForm, color: e.target.value })}
                          placeholder="#RRGGBB"
                        />
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>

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
                    {typeForm.name || 'Category Name'}
                  </p>
                  <Badge variant={getCategoryBadgeVariant(typeForm.category)} size="sm">
                    {typeForm.category}
                  </Badge>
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
              {editingType ? 'Update' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add/Edit Subtype Dialog */}
      <Dialog open={subtypeDialog} onOpenChange={setSubtypeDialog}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              {editingSubtype ? 'Edit Subcategory' : 'Create Subcategory'}
            </DialogTitle>
            {selectedTypeForSubtype && (
              <DialogDescription>
                in {selectedTypeForSubtype.name}
              </DialogDescription>
            )}
          </DialogHeader>

          <div className="py-4">
            <div className="space-y-2">
              <Label htmlFor="subtypeName">Subcategory Name</Label>
              <Input
                id="subtypeName"
                value={subtypeForm.name}
                onChange={(e) => setSubtypeForm({ ...subtypeForm, name: e.target.value })}
                placeholder="e.g., Salary, Groceries, Public Transport"
              />
            </div>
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
              {editingSubtype ? 'Update' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteConfirm} onOpenChange={() => setDeleteConfirm(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Confirm Delete</DialogTitle>
            <DialogDescription className="sr-only">
              Confirm deletion of this category or subcategory.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 space-y-3">
            <div className="flex items-start gap-3 p-4 rounded-lg bg-warning/10 text-warning border border-warning/20">
              <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5" />
              <p className="text-sm">
                Are you sure you want to delete the {deleteConfirm?.type} "{deleteConfirm?.item?.name}"?
              </p>
            </div>
            {deleteConfirm?.warning && (
              <div className="flex items-start gap-3 p-4 rounded-lg bg-error/10 text-error border border-error/20">
                <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5" />
                <p className="text-sm">{deleteConfirm.warning}</p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDelete}
              loading={deleteTypeMutation.isPending || deleteSubtypeMutation.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <MoveLinesDialog
        from={movingFrom}
        categories={categoriesData || []}
        onClose={() => setMovingFrom(null)}
      />
    </div>
  );
}

/** Categories only the app files rows under: nothing is moved into them. */
const APP_ONLY_CATEGORIES = ['Investments', 'Debt Interest', 'Debt Principal'];

function ManagedBadge() {
  return (
    <Badge
      variant="default"
      size="sm"
      title="The app files lines here itself (trades, loan payments, transfers). It cannot be renamed or deleted."
    >
      Managed by the app
    </Badge>
  );
}

/** Move the lines entered by hand under a subcategory to another one. Lines
 * written by a trade or loan payment stay; a refund follows its expense. */
function MoveLinesDialog({
  from,
  categories,
  onClose,
}: {
  from: { category: any; subtype: any } | null;
  categories: any[];
  onClose: () => void;
}) {
  const [target, setTarget] = useState('');
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: () => categoriesAPI.moveRows(from!.subtype.id, Number(target)),
    onSuccess: (response) => {
      queryClient.invalidateQueries();
      toast.success(response.data.message);
      setTarget('');
      onClose();
    },
    onError: (error: any) =>
      toast.error(`Could not move them: ${error.response?.data?.detail || error.message}`),
  });
  const manual = from?.subtype.manual_count || 0;

  return (
    <Dialog open={!!from} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Move its lines</DialogTitle>
          <DialogDescription>
            {from &&
              `${manual} line${manual !== 1 ? 's' : ''} entered by hand under ${from.category.name} › ${from.subtype.name}.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-4">
          <Label htmlFor="move-target">Move them to</Label>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger id="move-target">
              <SelectValue placeholder="Choose a subcategory" />
            </SelectTrigger>
            <SelectContent>
              {categories
                .filter((c: any) => !APP_ONLY_CATEGORIES.includes(c.name))
                .map((c: any) => (
                  <SelectGroup key={c.id}>
                    <SelectLabel>{c.name}</SelectLabel>
                    {c.subtypes
                      ?.filter((s: any) => !s.app_owned && s.id !== from?.subtype.id)
                      .map((s: any) => (
                        <SelectItem key={s.id} value={String(s.id)}>
                          {s.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                ))}
            </SelectContent>
          </Select>
          {from?.subtype.app_owned && (
            <p className="text-xs text-foreground-muted">
              The lines written by trades or loan payments stay where they are.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={!target}
            loading={mutation.isPending}
          >
            Move {manual} line{manual !== 1 ? 's' : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
