/**
 * Categorization rules (2.33.0), on the Categories page: "lines whose shop or
 * description contains REWE go to Food › Groceries". A rule files a new line
 * by itself in the add window, typed or from a bank statement, before the
 * suggestion from past lines. Also made from the add window ("Always file
 * lines from … under this category").
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Trash2, Wand2 } from 'lucide-react';
import {
  Button, Card, FormField, Input, Select, SelectContent, SelectGroup, SelectItem,
  SelectLabel, SelectTrigger, SelectValue,
} from './shadcn';
import { categoriesAPI } from '../services/api';
import { useToast } from '../contexts/ToastContext';

export default function CategoryRules({ categories }: { categories: any[] }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState('');
  const [subtypeId, setSubtypeId] = useState('');

  const { data: rules = [] } = useQuery({
    queryKey: ['category-rules'],
    queryFn: async () => (await categoriesAPI.getRules()).data.rules || [],
  });

  const save = useMutation({
    mutationFn: () => categoriesAPI.saveRule({ match_text: text.trim(), subtype_id: Number(subtypeId) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['category-rules'] });
      toast.success('Rule saved');
      setText('');
      setSubtypeId('');
    },
    onError: (error: any) =>
      toast.error(`Could not save: ${error.response?.data?.detail || error.message}`),
  });

  const remove = useMutation({
    mutationFn: (id: number) => categoriesAPI.deleteRule(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['category-rules'] }),
    onError: (error: any) =>
      toast.error(`Could not delete: ${error.response?.data?.detail || error.message}`),
  });

  // Where a rule can send lines: not the categories the app fills itself.
  const targets = categories
    .filter((category: any) => !category.app_managed)
    .map((category: any) => ({
      ...category,
      subtypes: (category.subtypes || []).filter((subtype: any) => !subtype.app_owned),
    }))
    .filter((category: any) => category.subtypes.length > 0);

  return (
    <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
      <div className="flex items-center gap-2 mb-1">
        <Wand2 className="w-5 h-5 text-primary" />
        <h2 className="text-lg font-semibold text-foreground">Rules</h2>
      </div>
      <p className="text-sm text-foreground-muted mb-5">
        Lines whose shop or description contains these words are filed by themselves, when you
        add them or import a bank statement. You can always change the category of a line afterwards.
      </p>

      {rules.length === 0 ? (
        <p className="text-sm text-foreground-muted mb-5">
          No rules yet. Add one below, or tick "Always file lines from … under this category" when you add a line.
        </p>
      ) : (
        <ul className="divide-y divide-border mb-5">
          {rules.map((rule: any) => (
            <li key={rule.id} className="flex items-center gap-3 py-2.5 text-sm">
              <span className="font-medium text-foreground">"{rule.match_text}"</span>
              <ArrowRight className="w-4 h-4 text-foreground-subtle flex-shrink-0" />
              <span className="flex-1 text-foreground-muted">{rule.type_name} › {rule.subtype_name}</span>
              <button
                type="button"
                onClick={() => remove.mutate(rule.id)}
                aria-label={`Delete the rule for "${rule.match_text}"`}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-foreground-muted hover:text-error hover:bg-surface-hover"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <FormField label="When the shop or description contains" helperText="For example REWE, Netflix, Pharmacy">
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Words to look for" />
        </FormField>
        <FormField label="File it under" helperText="The subcategory the lines go to">
          <Select value={subtypeId} onValueChange={setSubtypeId}>
            <SelectTrigger>
              <SelectValue placeholder="Choose a subcategory" />
            </SelectTrigger>
            <SelectContent>
              {targets.map((category: any) => (
                <SelectGroup key={category.id}>
                  <SelectLabel>{category.name}</SelectLabel>
                  {category.subtypes.map((subtype: any) => (
                    <SelectItem key={subtype.id} value={String(subtype.id)}>
                      {category.name} › {subtype.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <Button type="submit" disabled={text.trim().length < 2 || !subtypeId || save.isPending} className="md:mb-6">
          Add rule
        </Button>
      </form>
    </Card>
  );
}
