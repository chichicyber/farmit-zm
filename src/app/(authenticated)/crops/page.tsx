'use client';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import { zodResolver } from '@hookform/resolvers/zod';
import { PlusCircle, Leaf, Tractor, Grab, SprayCan, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { format } from 'date-fns';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { useLanguage } from '@/contexts/language-context';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { collection } from 'firebase/firestore';
import {
  CROPS,
  addCrop,
  cropTasks,
  dateInputToTimestamp,
  deleteCrop,
  toDate,
  updateCrop,
  type CropRecord,
  type CropReminderText,
} from '@/lib/farm-data';
import { GROWTH_STAGES, LIMITS } from '@/lib/schema';

const cropSchema = z
  .object({
    cropType: z
      .string()
      .trim()
      .min(1, 'Crop type is required')
      .max(LIMITS.cropType, `Keep it under ${LIMITS.cropType} characters`),
    plantingDate: z.string().min(1, 'Planting date is required'),
    growthStage: z.string().min(1, 'Growth stage is required'),
    expectedHarvestDate: z.string().min(1, 'Expected harvest date is required'),
  })
  .refine((v) => v.expectedHarvestDate >= v.plantingDate, {
    message: 'Harvest must be on or after the planting date',
    path: ['expectedHarvestDate'],
  });

type CropFormData = z.infer<typeof cropSchema>;

type Crop = {
  id: string;
  cropType: string;
  plantingDate: Date;
  expectedHarvestDate: Date;
  growthStage: string;
};

const growthStages = GROWTH_STAGES;

const taskIcons = { weed: Grab, fertilize: Leaf, scout: SprayCan } as const;
const taskLabels = {
  weed: 'cropTracking.table.task.weedBy',
  fertilize: 'cropTracking.table.task.fertilizeBy',
  scout: 'cropTracking.table.task.scoutBy',
} as const;

const emptyForm: CropFormData = {
  cropType: '',
  plantingDate: '',
  growthStage: '',
  expectedHarvestDate: '',
};

export default function CropsPage() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingCrop, setEditingCrop] = useState<Crop | null>(null);
  const [cropToDelete, setCropToDelete] = useState<Crop | null>(null);

  const cropsQuery = useMemoFirebase(
    () => (user && firestore ? collection(firestore, 'users', user.uid, CROPS) : null),
    [user, firestore]
  );
  const { data: records, isLoading: areCropsLoading, error } = useCollection<CropRecord>(cropsQuery);
  const isLoading = isUserLoading || areCropsLoading;

  // Newest planting first; records with unreadable dates are skipped rather than crashing the page.
  const crops = useMemo<Crop[]>(
    () =>
      (records ?? [])
        .map((r) => {
          const plantingDate = toDate(r.plantingDate);
          const expectedHarvestDate = toDate(r.expectedHarvestDate);
          if (!plantingDate || !expectedHarvestDate) return null;
          return { id: r.id, cropType: r.cropType, growthStage: r.growthStage, plantingDate, expectedHarvestDate };
        })
        .filter((c): c is Crop => c !== null)
        .sort((a, b) => b.plantingDate.getTime() - a.plantingDate.getTime()),
    [records]
  );

  const reminderText: CropReminderText = {
    weed: (crop) => t('cropTracking.reminder.weed', { crop }),
    fertilize: (crop) => t('cropTracking.reminder.fertilize', { crop }),
    scout: (crop) => t('cropTracking.reminder.scout', { crop }),
    harvest: (crop) => t('cropTracking.reminder.harvest', { crop }),
  };

  const onWriteError = () =>
    toast({
      variant: 'destructive',
      title: t('cropTracking.toast.error.title'),
      description: t('cropTracking.toast.error.description'),
    });

  const form = useForm<CropFormData>({
    resolver: zodResolver(cropSchema),
    defaultValues: emptyForm,
  });

  const openAdd = () => {
    setEditingCrop(null);
    form.reset(emptyForm);
    setIsDialogOpen(true);
  };

  const openEdit = (crop: Crop) => {
    setEditingCrop(crop);
    form.reset({
      cropType: crop.cropType,
      plantingDate: format(crop.plantingDate, 'yyyy-MM-dd'),
      growthStage: crop.growthStage,
      expectedHarvestDate: format(crop.expectedHarvestDate, 'yyyy-MM-dd'),
    });
    setIsDialogOpen(true);
  };

  const onSubmit = (values: CropFormData) => {
    if (!user || !firestore) return;
    const crop = {
      cropType: values.cropType,
      growthStage: values.growthStage,
      plantingDate: dateInputToTimestamp(values.plantingDate),
      expectedHarvestDate: dateInputToTimestamp(values.expectedHarvestDate),
    };

    if (editingCrop) {
      updateCrop(firestore, user.uid, editingCrop.id, crop, reminderText, onWriteError);
      toast({
        title: t('cropTracking.toast.editSuccess.title'),
        description: t('cropTracking.toast.editSuccess.description', { cropType: values.cropType }),
      });
    } else {
      addCrop(firestore, user.uid, crop, reminderText, onWriteError);
      toast({
        title: t('cropTracking.toast.addSuccess.title'),
        description: t('cropTracking.toast.addSuccess.description', { cropType: values.cropType }),
      });
    }
    setIsDialogOpen(false);
    setEditingCrop(null);
    form.reset(emptyForm);
  };

  const handleDelete = (crop: Crop) => {
    if (!user || !firestore) return;
    deleteCrop(firestore, user.uid, crop.id, onWriteError);
    toast({
      title: t('cropTracking.toast.deleteSuccess.title'),
      description: t('cropTracking.toast.deleteSuccess.description', { cropType: crop.cropType }),
    });
  };

  const stageLabel = (stage: string) => {
    const key = `growthStages.${stage.toLowerCase()}`;
    const label = t(key);
    return label === key ? stage : label;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight sm:text-3xl">
            <span className="icon-tile h-12 w-12 bg-primary/10 text-primary [&_svg]:h-6 [&_svg]:w-6"><Tractor /></span>
            {t('cropTracking.title')}
          </h1>
          <p className="text-muted-foreground">
            {t('cropTracking.description')}
          </p>
        </div>
        <div className="flex w-full sm:w-auto">
          <Button className="w-full" onClick={openAdd} disabled={!user}>
            <PlusCircle /> {t('cropTracking.addCropButton')}
          </Button>
        </div>
      </div>

      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          setIsDialogOpen(open);
          if (!open) {
            setEditingCrop(null);
            form.reset(emptyForm);
          }
        }}
      >
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>
              {editingCrop ? t('cropTracking.editDialog.title') : t('cropTracking.addDialog.title')}
            </DialogTitle>
            <DialogDescription>
              {editingCrop ? t('cropTracking.editDialog.description') : t('cropTracking.addDialog.description')}
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4">
              <FormField
                control={form.control}
                name="cropType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('cropTracking.form.cropType.label')}</FormLabel>
                    <FormControl>
                      <Input placeholder={t('cropTracking.form.cropType.placeholder')} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="plantingDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('cropTracking.form.plantingDate.label')}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="growthStage"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('cropTracking.form.growthStage.label')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t('cropTracking.form.growthStage.placeholder')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {growthStages.map((stage) => (
                          <SelectItem key={stage} value={stage}>{stageLabel(stage)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="expectedHarvestDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('cropTracking.form.expectedHarvestDate.label')}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="secondary">{t('common.cancel')}</Button>
                </DialogClose>
                <Button type="submit">
                  {editingCrop ? t('common.saveChanges') : t('common.saveRecord')}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Card>
        <CardHeader>
          <CardTitle>{t('cropTracking.yourCropsCard.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          {error && (
            <p className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {t('cropTracking.loadError')}
            </p>
          )}
          {/* Phones: one card per crop */}
          <div className="space-y-3 md:hidden">
            {isLoading ? (
              Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)
            ) : crops.length > 0 ? (
              crops.map((crop) => (
                <div key={crop.id} className="rounded-xl border bg-card p-4 shadow-soft">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-semibold">{crop.cropType}</p>
                      <Badge variant="secondary" className="mt-1">{stageLabel(crop.growthStage)}</Badge>
                    </div>
                    <Button variant="ghost" size="icon" className="-mr-2 -mt-1" onClick={() => openEdit(crop)}>
                      <Pencil />
                      <span className="sr-only">{t('common.edit')}</span>
                    </Button>
                    <Button variant="ghost" size="icon" className="-mr-2 -mt-1" onClick={() => setCropToDelete(crop)}>
                      <Trash2 className="text-destructive" />
                      <span className="sr-only">{t('common.delete')}</span>
                    </Button>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">{t('cropTracking.table.header.plantingDate')}</dt>
                      <dd className="font-medium">{format(crop.plantingDate, 'd MMM yyyy')}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">{t('cropTracking.table.header.expectedHarvest')}</dt>
                      <dd className="font-medium">{format(crop.expectedHarvestDate, 'd MMM yyyy')}</dd>
                    </div>
                  </dl>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {cropTasks(crop.plantingDate).map((task) => {
                      const Icon = taskIcons[task.key];
                      return (
                        <Badge key={task.key} variant="outline" className="text-xs">
                          <Icon className="mr-1 h-3 w-3" />
                          {t(taskLabels[task.key])}: {format(task.date, 'd MMM')}
                        </Badge>
                      );
                    })}
                  </div>
                </div>
              ))
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">{t('cropTracking.table.noCropsFound')}</p>
            )}
          </div>

          {/* Tablets and up: table */}
          <div className="hidden overflow-x-auto md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('cropTracking.table.header.name')}</TableHead>
                  <TableHead>{t('cropTracking.table.header.plantingDate')}</TableHead>
                  <TableHead>{t('cropTracking.table.header.growthStage')}</TableHead>
                  <TableHead>{t('cropTracking.table.header.expectedHarvest')}</TableHead>
                  <TableHead>{t('cropTracking.table.header.upcomingTasks')}</TableHead>
                  <TableHead className="text-right">{t('cropTracking.table.header.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={6} className="h-12 text-center">
                        <Skeleton className="h-8 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : crops.length > 0 ? (
                  crops.map((crop) => (
                    <TableRow key={crop.id}>
                      <TableCell className="font-medium">{crop.cropType}</TableCell>
                      <TableCell>{format(crop.plantingDate, 'PPP')}</TableCell>
                      <TableCell>{stageLabel(crop.growthStage)}</TableCell>
                      <TableCell>{format(crop.expectedHarvestDate, 'PPP')}</TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-2">
                          {cropTasks(crop.plantingDate).map((task) => {
                            const Icon = taskIcons[task.key];
                            return (
                              <Badge key={task.key} variant="outline" className="text-xs w-fit">
                                <Icon className="mr-1 h-3 w-3" />
                                {t(taskLabels[task.key])}: {format(task.date, 'PPP')}
                              </Badge>
                            );
                          })}
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button variant="ghost" size="icon" onClick={() => openEdit(crop)}>
                          <Pencil />
                          <span className="sr-only">{t('common.edit')}</span>
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setCropToDelete(crop)}>
                          <Trash2 className="text-destructive" />
                          <span className="sr-only">{t('common.delete')}</span>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center">
                      {t('cropTracking.table.noCropsFound')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={!!cropToDelete} onOpenChange={(open) => !open && setCropToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.areYouSure')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('cropTracking.deleteDialog.description', { cropType: cropToDelete?.cropType ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (cropToDelete) handleDelete(cropToDelete);
                setCropToDelete(null);
              }}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
