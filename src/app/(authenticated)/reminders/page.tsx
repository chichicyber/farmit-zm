'use client';

import { useUser, useCollection, useFirestore, useMemoFirebase } from '@/firebase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { collection, query, where } from 'firebase/firestore';
import { Bell, Calendar, CheckCircle, PlusCircle, Trash2 } from 'lucide-react';
import { format, formatDistanceToNow, startOfDay } from 'date-fns';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLanguage } from '@/contexts/language-context';
import {
  REMINDERS,
  addReminder,
  completeReminder,
  dateInputToTimestamp,
  deleteReminder,
  toDate,
  type ReminderCategory,
  type ReminderPriority,
  type ReminderRecord,
} from '@/lib/farm-data';
import { LIMITS, REMINDER_CATEGORIES, REMINDER_PRIORITIES } from '@/lib/schema';

const categories: readonly ReminderCategory[] = REMINDER_CATEGORIES;
const priorities: readonly ReminderPriority[] = REMINDER_PRIORITIES;

const reminderSchema = z.object({
  task: z
    .string()
    .trim()
    .min(1, 'Describe the task')
    .max(LIMITS.reminderTask, `Keep it under ${LIMITS.reminderTask} characters`),
  dueDate: z.string().min(1, 'Pick a due date'),
  category: z.enum(REMINDER_CATEGORIES),
  priority: z.enum(REMINDER_PRIORITIES),
});

type ReminderFormData = z.infer<typeof reminderSchema>;

const emptyForm: ReminderFormData = {
  task: '',
  dueDate: format(new Date(), 'yyyy-MM-dd'),
  category: 'General',
  priority: 'Medium',
};

type Reminder = Omit<ReminderRecord, 'dueDate'> & { dueDate: Date };

export default function RemindersPage() {
  const { t } = useLanguage();
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const remindersQuery = useMemoFirebase(() => {
    if (!user || !firestore) return null;
    return query(
      collection(firestore, 'users', user.uid, REMINDERS),
      where('isCompleted', '==', false)
    );
  }, [user, firestore]);

  const { data: openReminders, isLoading: areRemindersLoading, error } =
    useCollection<ReminderRecord>(remindersQuery);
  const isLoading = isUserLoading || areRemindersLoading;

  // Sorted here rather than with orderBy: filtering on isCompleted while ordering by dueDate
  // needs a composite index, and without one the query fails and the list stays empty.
  const reminders = useMemo<Reminder[]>(
    () =>
      (openReminders ?? [])
        .map((r) => {
          const dueDate = toDate(r.dueDate);
          return dueDate ? { ...r, dueDate } : null;
        })
        .filter((r): r is Reminder => r !== null)
        .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime()),
    [openReminders]
  );

  const form = useForm<ReminderFormData>({
    resolver: zodResolver(reminderSchema),
    defaultValues: emptyForm,
  });

  const onWriteError = () =>
    toast({
      variant: 'destructive',
      title: t('reminders.toast.error.title'),
      description: t('reminders.toast.error.description'),
    });

  const onSubmit = (values: ReminderFormData) => {
    if (!user || !firestore) return;
    addReminder(
      firestore,
      user.uid,
      {
        task: values.task,
        dueDate: dateInputToTimestamp(values.dueDate),
        category: values.category,
        priority: values.priority,
      },
      onWriteError
    );
    toast({
      title: t('reminders.toast.added.title'),
      description: t('reminders.toast.added.description'),
    });
    setIsDialogOpen(false);
    form.reset({ ...emptyForm, dueDate: format(new Date(), 'yyyy-MM-dd') });
  };

  const handleMarkAsDone = (reminderId: string) => {
    if (!user || !firestore) return;
    completeReminder(firestore, user.uid, reminderId, onWriteError);
    toast({
      title: t('reminders.toast.completed.title'),
      description: t('reminders.toast.completed.description'),
    });
  };

  const handleDelete = (reminderId: string) => {
    if (!user || !firestore) return;
    deleteReminder(firestore, user.uid, reminderId, onWriteError);
  };

  const isOverdue = (dueDate: Date) => dueDate < startOfDay(new Date());

  const getDueDateString = (dueDate: Date) => {
    const distance = formatDistanceToNow(dueDate, { addSuffix: true });
    return isOverdue(dueDate) ? `${distance} (${t('reminders.overdue')})` : distance;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight sm:text-3xl">
            <span className="icon-tile h-12 w-12 bg-primary/10 text-primary [&_svg]:h-6 [&_svg]:w-6"><Bell /></span>
            {t('reminders.title')}
          </h1>
          <p className="text-muted-foreground">
            {t('reminders.description')}
          </p>
        </div>
        <div className="flex w-full sm:w-auto">
          <Button className="w-full" onClick={() => setIsDialogOpen(true)} disabled={!user}>
            <PlusCircle /> {t('reminders.addButton')}
          </Button>
        </div>
      </div>

      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          setIsDialogOpen(open);
          if (!open) form.reset({ ...emptyForm, dueDate: format(new Date(), 'yyyy-MM-dd') });
        }}
      >
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>{t('reminders.addDialog.title')}</DialogTitle>
            <DialogDescription>{t('reminders.addDialog.description')}</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4">
              <FormField
                control={form.control}
                name="task"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('reminders.form.task.label')}</FormLabel>
                    <FormControl>
                      <Input placeholder={t('reminders.form.task.placeholder')} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="dueDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('reminders.form.dueDate.label')}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('reminders.form.category.label')}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {categories.map((c) => (
                            <SelectItem key={c} value={c}>{t(`reminders.categories.${c.toLowerCase()}`)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="priority"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('reminders.form.priority.label')}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {priorities.map((p) => (
                            <SelectItem key={p} value={p}>{t(`reminders.priorities.${p.toLowerCase()}`)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="secondary">{t('common.cancel')}</Button>
                </DialogClose>
                <Button type="submit">{t('common.save')}</Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Card>
        <CardHeader>
          <CardTitle>{t('reminders.upcomingTasksCard.title')}</CardTitle>
          <CardDescription>
            {t('reminders.upcomingTasksCard.description')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error && (
            <p className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {t('reminders.loadError')}
            </p>
          )}
          <div className="space-y-4">
            {isLoading ? (
              <>
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </>
            ) : reminders.length > 0 ? (
              reminders.map((reminder) => (
                <div key={reminder.id} className="flex flex-col sm:flex-row items-start gap-4 rounded-lg border p-4 transition-colors hover:bg-card">
                  <div className="mt-1">
                    <Bell className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1">
                    <p className="font-medium">{reminder.task}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <div className="flex items-center gap-1">
                        <Calendar className="h-4 w-4" />
                        <span className={isOverdue(reminder.dueDate) ? 'text-destructive font-semibold' : ''}>
                          {getDueDateString(reminder.dueDate)} · {format(reminder.dueDate, 'PPP')}
                        </span>
                      </div>
                      {reminder.category && (
                        <Badge variant="outline">{t(`reminders.categories.${reminder.category.toLowerCase()}`)}</Badge>
                      )}
                      {reminder.priority && (
                        <Badge
                          variant={reminder.priority === 'High' ? 'destructive' : reminder.priority === 'Medium' ? 'secondary' : 'outline'}
                        >
                          {t(`reminders.priorities.${reminder.priority.toLowerCase()}`)} {t('reminders.prioritySuffix')}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex w-full items-center gap-1 sm:ml-auto sm:mt-0 sm:w-auto">
                    <Button onClick={() => handleMarkAsDone(reminder.id)} size="sm" className="flex-1 sm:flex-none">
                      <CheckCircle className="h-4 w-4" />
                      <span>{t('reminders.markAsDoneButton')}</span>
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => handleDelete(reminder.id)}>
                      <Trash2 className="text-destructive" />
                      <span className="sr-only">{t('common.delete')}</span>
                    </Button>
                  </div>
                </div>
              ))
            ) : (
              <div className="py-10 text-center text-muted-foreground">
                <p>{t('reminders.noUpcoming')}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
