'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
} from "@/components/ui/alert-dialog"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { format } from 'date-fns';
import { Map, PlusCircle, Rabbit, Pencil, Trash2, Clock, CalendarCheck, Radio, Fence } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useLanguage } from '@/contexts/language-context';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { collection } from 'firebase/firestore';
import { useAuth } from '@/hooks/use-auth';
import { linkCollar, unlinkCollar } from '@/app/actions/collars';
import {
  ANIMALS,
  FIELDS,
  addAnimal,
  type FieldRecord,
  dateInputToTimestamp,
  deleteAnimal,
  toDate,
  updateAnimal,
  type AnimalRecord,
} from '@/lib/farm-data';
import { ANIMAL_TYPES, HEALTH_STATUSES, LIMITS } from '@/lib/schema';

const optionalNumber = (min: number, max: number) =>
  z.preprocess(
    (a) => (a === '' || a === null ? undefined : a),
    z.coerce.number().min(min).max(max).optional()
  );

const animalSchema = z.object({
  tagId: z
    .string()
    .trim()
    .min(1, 'Tag ID is required')
    .max(LIMITS.tagId, `Keep it under ${LIMITS.tagId} characters`),
  animalType: z.string().min(1, 'Animal type is required'),
  healthStatus: z.string().min(1, 'Health status is required'),
  nextVaccinationDate: z.string().min(1, 'Next vaccination date is required'),
  feedingSchedule: z
    .string()
    .max(LIMITS.feedingSchedule, `Keep it under ${LIMITS.feedingSchedule} characters`)
    .optional(),
  locationLatitude: optionalNumber(-90, 90),
  locationLongitude: optionalNumber(-180, 180),
  fieldId: z.string().optional(),
});

const NO_FIELD = '__none__';

type AnimalFormData = z.infer<typeof animalSchema>;

type Animal = {
  id: string;
  tagId: string;
  animalType: string;
  healthStatus: string;
  nextVaccinationDate: Date | null;
  feedingSchedule?: string;
  locationLatitude?: number;
  locationLongitude?: number;
  fieldId?: string | null;
  collarId?: string | null;
  lastSeen?: Date | null;
  battery?: number | null;
  outOfBounds?: boolean;
};

const healthStatuses = HEALTH_STATUSES;
const animalTypes = ANIMAL_TYPES;
const filterAnimalTypes = ['All', ...animalTypes];

const emptyForm: AnimalFormData = {
  tagId: '',
  animalType: '',
  healthStatus: '',
  nextVaccinationDate: '',
  feedingSchedule: '',
  locationLatitude: undefined,
  locationLongitude: undefined,
  fieldId: NO_FIELD,
};

export default function AnimalsPage() {
  const { t } = useLanguage();
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingAnimal, setEditingAnimal] = useState<Animal | null>(null);
  const [filterType, setFilterType] = useState('All');
  const [animalToDelete, setAnimalToDelete] = useState<Animal | null>(null);
  const { toast } = useToast();

  const { getIdToken } = useAuth();
  const [collarAnimal, setCollarAnimal] = useState<Animal | null>(null);
  const [collarForm, setCollarForm] = useState({ collarId: '', claimCode: '' });
  const [collarBusy, setCollarBusy] = useState(false);

  const fieldsQuery = useMemoFirebase(
    () => (user && firestore ? collection(firestore, 'users', user.uid, FIELDS) : null),
    [user, firestore]
  );
  const { data: fieldRecords } = useCollection<FieldRecord>(fieldsQuery);
  const fields = useMemo(
    () => (fieldRecords ?? []).slice().sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    [fieldRecords]
  );

  const animalsQuery = useMemoFirebase(
    () => (user && firestore ? collection(firestore, 'users', user.uid, ANIMALS) : null),
    [user, firestore]
  );
  const { data: records, isLoading: areAnimalsLoading, error } = useCollection<AnimalRecord>(animalsQuery);
  const isLoading = isUserLoading || areAnimalsLoading;

  const animals = useMemo<Animal[]>(
    () =>
      (records ?? [])
        .map((r) => ({
          id: r.id,
          tagId: r.tagId,
          animalType: r.animalType,
          healthStatus: r.healthStatus,
          nextVaccinationDate: toDate(r.nextVaccinationDate),
          feedingSchedule: r.feedingSchedule || undefined,
          locationLatitude: r.locationLatitude ?? undefined,
          locationLongitude: r.locationLongitude ?? undefined,
          fieldId: r.fieldId ?? null,
          collarId: r.collarId ?? null,
          lastSeen: toDate(r.lastPosition?.at),
          battery: r.lastPosition?.battery ?? null,
          outOfBounds: r.outOfBounds === true,
        }))
        .sort((a, b) => a.tagId.localeCompare(b.tagId)),
    [records]
  );

  const onWriteError = () =>
    toast({
      variant: 'destructive',
      title: t('animalTracking.toast.error.title'),
      description: t('animalTracking.toast.error.description'),
    });

  const form = useForm<AnimalFormData>({
    resolver: zodResolver(animalSchema),
    defaultValues: emptyForm,
  });

  const toRecord = (values: AnimalFormData) => ({
    tagId: values.tagId,
    animalType: values.animalType,
    healthStatus: values.healthStatus,
    nextVaccinationDate: dateInputToTimestamp(values.nextVaccinationDate),
    feedingSchedule: values.feedingSchedule?.trim() ?? '',
    locationLatitude: values.locationLatitude ?? null,
    locationLongitude: values.locationLongitude ?? null,
    fieldId: values.fieldId && values.fieldId !== NO_FIELD ? values.fieldId : null,
  });

  const typeLabel = (type: string) => {
    const key = `animalTypes.${type.toLowerCase()}`;
    const label = t(key);
    return label === key ? type : label;
  };

  const vaccinationTask = (values: AnimalFormData) =>
    t('animalTracking.reminder.vaccination', { tagId: values.tagId, type: typeLabel(values.animalType) });

  const onAddSubmit = (values: AnimalFormData) => {
    if (!user || !firestore) return;
    addAnimal(firestore, user.uid, toRecord(values), vaccinationTask(values), onWriteError);
    toast({
      title: t('animalTracking.toast.addSuccess.title'),
      description: t('animalTracking.toast.addSuccess.description', { tagId: values.tagId }),
    });
    form.reset(emptyForm);
    setIsAddDialogOpen(false);
  };

  const handleEditOpen = (animal: Animal) => {
    setEditingAnimal(animal);
    form.reset({
      tagId: animal.tagId,
      animalType: animal.animalType,
      healthStatus: animal.healthStatus,
      nextVaccinationDate: animal.nextVaccinationDate ? format(animal.nextVaccinationDate, 'yyyy-MM-dd') : '',
      feedingSchedule: animal.feedingSchedule || '',
      locationLatitude: animal.locationLatitude,
      locationLongitude: animal.locationLongitude,
      fieldId: animal.fieldId && fields.some((f) => f.id === animal.fieldId) ? animal.fieldId : NO_FIELD,
    });
    setIsEditDialogOpen(true);
  };

  const onEditSubmit = (values: AnimalFormData) => {
    if (!editingAnimal || !user || !firestore) return;
    updateAnimal(firestore, user.uid, editingAnimal.id, toRecord(values), vaccinationTask(values), onWriteError);
    toast({
      title: t('animalTracking.toast.editSuccess.title'),
      description: t('animalTracking.toast.editSuccess.description', { tagId: values.tagId }),
    });
    setIsEditDialogOpen(false);
    setEditingAnimal(null);
    form.reset(emptyForm);
  };

  const handleDelete = (animal: Animal) => {
    if (!user || !firestore) return;
    deleteAnimal(firestore, user.uid, animal.id, onWriteError);
    toast({
      title: t('animalTracking.toast.deleteSuccess.title'),
      description: t('animalTracking.toast.deleteSuccess.description', { tagId: animal.tagId }),
    });
  };

  const openCollar = (animal: Animal) => {
    setCollarForm({ collarId: '', claimCode: '' });
    setCollarAnimal(animal);
  };

  const submitLinkCollar = async () => {
    if (!collarAnimal) return;
    setCollarBusy(true);
    try {
      const result = await linkCollar(await getIdToken(), collarForm.collarId, collarForm.claimCode, collarAnimal.id);
      if (result.ok) {
        toast({ title: t('animalTracking.collar.linked', { tagId: collarAnimal.tagId }) });
        setCollarAnimal(null);
      } else {
        toast({ variant: 'destructive', title: t('animalTracking.collar.failed'), description: result.error });
      }
    } catch (error) {
      toast({ variant: 'destructive', title: t('animalTracking.collar.failed'), description: (error as Error).message });
    } finally {
      setCollarBusy(false);
    }
  };

  const submitUnlinkCollar = async () => {
    if (!collarAnimal) return;
    setCollarBusy(true);
    try {
      const result = await unlinkCollar(await getIdToken(), collarAnimal.id);
      if (result.ok) {
        toast({ title: t('animalTracking.collar.unlinked', { tagId: collarAnimal.tagId }) });
        setCollarAnimal(null);
      } else {
        toast({ variant: 'destructive', title: t('animalTracking.collar.failed'), description: result.error });
      }
    } catch (error) {
      toast({ variant: 'destructive', title: t('animalTracking.collar.failed'), description: (error as Error).message });
    } finally {
      setCollarBusy(false);
    }
  };

  const fieldSelect = (
    <FormField
      control={form.control}
      name="fieldId"
      render={({ field }) => (
        <FormItem>
          <FormLabel>{t('animalTracking.form.field.label')}</FormLabel>
          <Select onValueChange={field.onChange} value={field.value ?? NO_FIELD}>
            <FormControl>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              <SelectItem value={NO_FIELD}>{t('animalTracking.form.field.any')}</SelectItem>
              {fields.map((f) => (
                <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fields.length === 0 && (
            <p className="text-xs text-muted-foreground">{t('animalTracking.form.field.none')}</p>
          )}
          <FormMessage />
        </FormItem>
      )}
    />
  );

  const healthBadge = (animal: Animal) => (
    <Badge
      variant={animal.healthStatus === 'Healthy' ? 'default' : animal.healthStatus === 'Sick' ? 'destructive' : 'secondary'}
      className={animal.healthStatus === 'Healthy' ? 'bg-primary/15 text-primary border-primary/40 hover:bg-primary/15' : ''}
    >
      {t(`animalHealth.${animal.healthStatus.replace(' ', '').toLowerCase()}`)}
    </Badge>
  );

  const detailBadges = (animal: Animal) => {
    const field = animal.fieldId ? fields.find((f) => f.id === animal.fieldId) : undefined;
    return (
      <>
        {animal.feedingSchedule && (
          <Badge variant="outline" className="text-xs">
            <Clock className="mr-1 h-3 w-3" />
            {t('animalTracking.table.feed')}: {animal.feedingSchedule}
          </Badge>
        )}
        {field && (
          <Badge variant="outline" className="text-xs">
            <Fence className="mr-1 h-3 w-3" />
            {field.name}
          </Badge>
        )}
        {animal.collarId && (
          <Badge variant={animal.outOfBounds ? 'destructive' : 'outline'} className="text-xs">
            <Radio className="mr-1 h-3 w-3" />
            {animal.outOfBounds
              ? t('animalTracking.collar.outside')
              : animal.lastSeen
              ? t('animalTracking.collar.lastSeen', { time: formatDistanceToNow(animal.lastSeen, { addSuffix: true }) })
              : t('animalTracking.collar.waiting')}
            {typeof animal.battery === 'number' && ` · ${Math.round(animal.battery)}%`}
          </Badge>
        )}
        {animal.nextVaccinationDate && (
          <Badge variant="outline" className="text-xs">
            <CalendarCheck className="mr-1 h-3 w-3" />
            {t('animalTracking.table.vax')}: {format(animal.nextVaccinationDate, 'd MMM yyyy')}
          </Badge>
        )}
      </>
    );
  };

  const actionButtons = (animal: Animal) => (
    <>
      <Button variant="ghost" size="icon" onClick={() => openCollar(animal)}>
        <Radio className={animal.collarId ? 'text-primary' : ''} />
        <span className="sr-only">{t('animalTracking.collar.button')}</span>
      </Button>
      <Button variant="ghost" size="icon" onClick={() => handleEditOpen(animal)}>
        <Pencil />
        <span className="sr-only">{t('animalTracking.table.editSr')}</span>
      </Button>
      <Button variant="ghost" size="icon" onClick={() => setAnimalToDelete(animal)}>
        <Trash2 className="text-destructive" />
        <span className="sr-only">{t('animalTracking.table.deleteSr')}</span>
      </Button>
    </>
  );

  const filteredAnimals = animals.filter(
    (animal) => filterType === 'All' || animal.animalType === filterType
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight sm:text-3xl">
            <span className="icon-tile h-12 w-12 bg-primary/10 text-primary [&_svg]:h-6 [&_svg]:w-6"><Rabbit /></span>
            {t('animalTracking.title')}
          </h1>
          <p className="text-muted-foreground">
            {t('animalTracking.description')}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
           <Link href="/animals/map" passHref>
            <Button variant="outline" className="w-full">
              <Map /> {t('animalTracking.viewMapButton')}
            </Button>
          </Link>
          <Dialog open={isAddDialogOpen} onOpenChange={(isOpen) => {
            if(!isOpen) form.reset();
            setIsAddDialogOpen(isOpen);
          }}>
            <DialogTrigger asChild>
              <Button className="w-full" disabled={!user}>
                <PlusCircle /> {t('animalTracking.addAnimalButton')}
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[425px]">
              <DialogHeader>
                <DialogTitle>{t('animalTracking.addDialog.title')}</DialogTitle>
                <DialogDescription>
                  {t('animalTracking.addDialog.description')}
                </DialogDescription>
              </DialogHeader>
              <Form {...form}>
                <form
                  onSubmit={form.handleSubmit(onAddSubmit)}
                  className="space-y-4 py-4"
                >
                  <FormField
                    control={form.control}
                    name="tagId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('animalTracking.form.tagId.label')}</FormLabel>
                        <FormControl>
                          <Input placeholder={t('animalTracking.form.tagId.placeholder')} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                   <FormField
                    control={form.control}
                    name="animalType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('animalTracking.form.animalType.label')}</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t('animalTracking.form.animalType.placeholder')} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {animalTypes.map(type => (
                               <SelectItem key={type} value={type}>{t(`animalTypes.${type.toLowerCase()}`)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="healthStatus"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('animalTracking.form.healthStatus.label')}</FormLabel>
                         <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t('animalTracking.form.healthStatus.placeholder')} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {healthStatuses.map(status => (
                               <SelectItem key={status} value={status}>{t(`animalHealth.${status.replace(' ', '').toLowerCase()}`)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="nextVaccinationDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('animalTracking.form.nextVaccinationDate.label')}</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="feedingSchedule"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('animalTracking.form.feedingSchedule.label')}</FormLabel>
                        <FormControl>
                          <Textarea placeholder={t('animalTracking.form.feedingSchedule.placeholder')} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {fieldSelect}
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="locationLatitude"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('animalTracking.form.latitude.label')}</FormLabel>
                          <FormControl>
                            <Input type="number" step="any" placeholder="-15.416" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="locationLongitude"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('animalTracking.form.longitude.label')}</FormLabel>
                          <FormControl>
                            <Input type="number" step="any" placeholder="28.283" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button type="button" variant="secondary">{t('common.cancel')}</Button>
                    </DialogClose>
                    <Button type="submit" loading={form.formState.isSubmitting}>
                      {form.formState.isSubmitting ? t('common.saving') : t('common.saveRecord')}
                    </Button>
                  </DialogFooter>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card>
        <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <CardTitle>{t('animalTracking.livestockCard.title')}</CardTitle>
                <div className="w-full sm:w-48">
                    <Select value={filterType} onValueChange={setFilterType}>
                        <SelectTrigger id="animal-type-filter" aria-label={t('animalTracking.livestockCard.filterAriaLabel')}>
                            <SelectValue placeholder={t('animalTracking.livestockCard.filterPlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                            {filterAnimalTypes.map(type => (
                                <SelectItem key={type} value={type}>{type === 'All' ? t('common.all') : t(`animalTypes.${type.toLowerCase()}`)}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>
        </CardHeader>
        <CardContent>
          {error && (
            <p className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {t('animalTracking.loadError')}
            </p>
          )}
          {/* Phones: one card per animal */}
          <div className="space-y-3 md:hidden">
            {isLoading ? (
              Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)
            ) : filteredAnimals.length > 0 ? (
              filteredAnimals.map((animal) => (
                <div key={animal.id} className="rounded-xl border bg-card p-4 shadow-soft">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-semibold">{animal.tagId}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="text-sm text-muted-foreground">{typeLabel(animal.animalType)}</span>
                        {healthBadge(animal)}
                      </div>
                    </div>
                    <div className="-mr-2 -mt-1 flex shrink-0">{actionButtons(animal)}</div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">{detailBadges(animal)}</div>
                </div>
              ))
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">{t('animalTracking.table.noAnimalsFound')}</p>
            )}
          </div>

          {/* Tablets and up: table */}
          <div className="hidden overflow-x-auto md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('animalTracking.table.header.tagId')}</TableHead>
                  <TableHead>{t('animalTracking.table.header.type')}</TableHead>
                  <TableHead>{t('animalTracking.table.header.healthStatus')}</TableHead>
                  <TableHead>{t('animalTracking.table.header.schedules')}</TableHead>
                  <TableHead className="text-right">{t('animalTracking.table.header.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({length: 3}).map((_, i) => (
                    <TableRow key={i}><TableCell colSpan={5}><Skeleton className="w-full h-8" /></TableCell></TableRow>
                  ))
                ) : filteredAnimals && filteredAnimals.length > 0 ? (
                  filteredAnimals.map((animal) => (
                    <TableRow key={animal.id}>
                      <TableCell className="font-medium">{animal.tagId}</TableCell>
                      <TableCell>{typeLabel(animal.animalType)}</TableCell>
                      <TableCell>{healthBadge(animal)}</TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-2 [&>*]:w-fit">{detailBadges(animal)}</div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">{actionButtons(animal)}</TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center">
                          {t('animalTracking.table.noAnimalsFound')}
                      </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      
      <AlertDialog open={!!animalToDelete} onOpenChange={(open) => !open && setAnimalToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.areYouSure')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('animalTracking.deleteDialog.description', { tagId: animalToDelete?.tagId ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (animalToDelete) handleDelete(animalToDelete);
                setAnimalToDelete(null);
              }}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Edit Animal Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={(isOpen) => {
            if(!isOpen) form.reset();
            setIsEditDialogOpen(isOpen);
            if (!isOpen) setEditingAnimal(null);
        }}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>{t('animalTracking.editDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('animalTracking.editDialog.description')}
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(onEditSubmit)}
              className="space-y-4 py-4"
            >
              <FormField
                control={form.control}
                name="tagId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('animalTracking.form.tagId.label')}</FormLabel>
                    <FormControl>
                      <Input placeholder={t('animalTracking.form.tagId.placeholder')} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="animalType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('animalTracking.form.animalType.label')}</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t('animalTracking.form.animalType.placeholder')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {animalTypes.map(type => (
                           <SelectItem key={type} value={type}>{t(`animalTypes.${type.toLowerCase()}`)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="healthStatus"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('animalTracking.form.healthStatus.label')}</FormLabel>
                     <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t('animalTracking.form.healthStatus.placeholder')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {healthStatuses.map(status => (
                           <SelectItem key={status} value={status}>{t(`animalHealth.${status.replace(' ', '').toLowerCase()}`)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="nextVaccinationDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('animalTracking.form.nextVaccinationDate.label')}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                  control={form.control}
                  name="feedingSchedule"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('animalTracking.form.feedingSchedule.label')}</FormLabel>
                      <FormControl>
                        <Textarea placeholder={t('animalTracking.form.feedingSchedule.placeholder')} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                 {fieldSelect}
                 <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="locationLatitude"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('animalTracking.form.latitude.label')}</FormLabel>
                          <FormControl>
                            <Input type="number" step="any" placeholder="-15.416" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="locationLongitude"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('animalTracking.form.longitude.label')}</FormLabel>
                          <FormControl>
                            <Input type="number" step="any" placeholder="28.283" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="secondary" onClick={() => { setIsEditDialogOpen(false); setEditingAnimal(null); form.reset(); }}>{t('common.cancel')}</Button>
                </DialogClose>
                <Button type="submit" loading={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? t('common.saving') : t('common.saveChanges')}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Tracking collar dialog */}
      <Dialog open={!!collarAnimal} onOpenChange={(open) => !open && !collarBusy && setCollarAnimal(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>{t('animalTracking.collar.title', { tagId: collarAnimal?.tagId ?? '' })}</DialogTitle>
            <DialogDescription>
              {collarAnimal?.collarId ? t('animalTracking.collar.linkedDescription') : t('animalTracking.collar.description')}
            </DialogDescription>
          </DialogHeader>
          {collarAnimal?.collarId ? (
            <div className="space-y-3 py-2 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">{t('animalTracking.collar.idLabel')}</span><span className="font-mono">{collarAnimal.collarId}</span></div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('animalTracking.collar.lastFix')}</span>
                <span>{collarAnimal.lastSeen ? formatDistanceToNow(collarAnimal.lastSeen, { addSuffix: true }) : t('animalTracking.collar.waiting')}</span>
              </div>
              {typeof collarAnimal.battery === 'number' && (
                <div className="flex justify-between"><span className="text-muted-foreground">{t('animalTracking.collar.battery')}</span><span>{Math.round(collarAnimal.battery)}%</span></div>
              )}
              <DialogFooter className="pt-4">
                <Button variant="secondary" onClick={() => setCollarAnimal(null)} disabled={collarBusy}>{t('common.cancel')}</Button>
                <Button variant="destructive" onClick={submitUnlinkCollar} loading={collarBusy}>{t('animalTracking.collar.remove')}</Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              className="space-y-4 py-2"
              onSubmit={(e) => {
                e.preventDefault();
                submitLinkCollar();
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="collar-id">{t('animalTracking.collar.idLabel')}</Label>
                <Input id="collar-id" placeholder="FC-7K2M9Q" autoCapitalize="characters" value={collarForm.collarId}
                  onChange={(e) => setCollarForm((f) => ({ ...f, collarId: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="claim-code">{t('animalTracking.collar.claimLabel')}</Label>
                <Input id="claim-code" placeholder="ABCD-EFGH" autoCapitalize="characters" value={collarForm.claimCode}
                  onChange={(e) => setCollarForm((f) => ({ ...f, claimCode: e.target.value }))} />
                <p className="text-xs text-muted-foreground">{t('animalTracking.collar.claimHelp')}</p>
              </div>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setCollarAnimal(null)} disabled={collarBusy}>{t('common.cancel')}</Button>
                <Button type="submit" loading={collarBusy} disabled={!collarForm.collarId.trim() || !collarForm.claimCode.trim()}>
                  {t('animalTracking.collar.link')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
