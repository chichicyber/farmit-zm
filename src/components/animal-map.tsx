'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import 'leaflet/dist/leaflet.css';
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import { formatDistanceToNow } from 'date-fns';
import { collection } from 'firebase/firestore';
import {
  BatteryLow,
  BatteryMedium,
  Check,
  Crosshair,
  Fence,
  Layers,
  LocateFixed,
  Maximize2,
  Minus,
  MoreVertical,
  Navigation,
  Pencil,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  ShieldAlert,
  Trash2,
  Type,
  Undo2,
  X,
  PawPrint,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { useToast } from '@/hooks/use-toast';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { useLanguage } from '@/contexts/language-context';
import { cn } from '@/lib/utils';
import {
  ANIMALS,
  FIELDS,
  FIELD_COLORS,
  addField,
  animalPosition,
  deleteField,
  updateField,
  type AnimalRecord,
  type FieldRecord,
} from '@/lib/farm-data';
import { areaHectares, centroid, fenceStatus, isInsidePolygon, type FenceStatus, type LatLng } from '@/lib/geo';

/** Zambia, for a farmer with no fields, animals or location yet. */
const COUNTRY_VIEW = { center: { lat: -13.4, lng: 27.85 }, zoom: 6 };
/** A collar that has not reported for this long is shown as "not reporting". */
const STALE_AFTER_MS = 2 * 60 * 60 * 1000;
const LOW_BATTERY = 20;

const TILES = {
  map: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
    maxZoom: 19,
  },
} as const;
type Basemap = keyof typeof TILES;

const statusColor: Record<FenceStatus, string> = {
  inside: '#2e7d32',
  outside: '#d32f2f',
  unassigned: '#78716c',
};

const animalEmoji: Record<string, string> = {
  cattle: '🐄',
  goat: '🐐',
  chicken: '🐔',
  pig: '🐖',
  sheep: '🐑',
};
const emojiFor = (type: string) => animalEmoji[type?.toLowerCase()] ?? '🐾';

type Filter = 'all' | 'outside' | 'collared';
type Focus = { key: number; points: LatLng[]; zoom?: number };

type LocatedAnimal = {
  record: AnimalRecord;
  position: { lat: number; lng: number; at: Date | null; live: boolean };
  status: FenceStatus;
  stale: boolean;
};

type FieldDialog = {
  open: boolean;
  name: string;
  color: string;
  points: LatLng[];
  fieldId?: string;
};

// ---------------------------------------------------------------------------------------------
// Leaflet helpers
// ---------------------------------------------------------------------------------------------

const iconCache = new Map<string, L.DivIcon>();

function animalIcon(a: LocatedAnimal, selected: boolean): L.DivIcon {
  const key = [a.record.animalType, a.status, a.position.live, a.stale, selected].join('|');
  const cached = iconCache.get(key);
  if (cached) return cached;
  const classes = [
    'map-pin',
    a.position.live ? '' : 'map-pin--manual',
    a.stale ? 'map-pin--stale' : '',
    selected ? 'map-pin--selected' : '',
  ].join(' ');
  const icon = L.divIcon({
    className: 'map-pin-icon',
    html: `<div class="${classes}" style="--pin:${statusColor[a.status]}">
      ${a.status === 'outside' && !a.stale ? '<span class="map-pin__pulse"></span>' : ''}
      <span class="map-pin__body">${emojiFor(a.record.animalType)}</span>
      ${a.position.live && !a.stale ? '<span class="map-pin__live"></span>' : ''}
    </div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    tooltipAnchor: [0, -20],
  });
  iconCache.set(key, icon);
  return icon;
}

function vertexIcon(color: string, first: boolean): L.DivIcon {
  const size = first ? 24 : 18;
  return L.divIcon({
    className: 'map-pin-icon',
    html: `<div class="map-vertex${first ? ' map-vertex--first' : ''}" style="--pin:${color}"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

/** Moves the map when `focus` changes: one point flies there, several are fitted into view. */
function FocusController({ focus }: { focus: Focus | null }) {
  const map = useMap();
  useEffect(() => {
    if (!focus || focus.points.length === 0) return;
    if (focus.points.length === 1) {
      map.flyTo([focus.points[0].lat, focus.points[0].lng], focus.zoom ?? 17, { duration: 0.8 });
    } else {
      map.flyToBounds(L.latLngBounds(focus.points.map((p) => [p.lat, p.lng])), {
        padding: [48, 48],
        maxZoom: 17,
        duration: 0.8,
      });
    }
  }, [focus, map]);
  return null;
}

/**
 * Leaflet measures its box once; when the box changes (phone rotated, sidebar collapsed,
 * window resized) it must measure again or tiles leave grey gaps.
 */
function ResizeWatcher({ onMap }: { onMap: (map: L.Map) => void }) {
  const map = useMap();
  useEffect(() => {
    onMap(map);
    const container = map.getContainer();
    const observer = new ResizeObserver(() => map.invalidateSize({ debounceMoveend: true }));
    observer.observe(container);
    return () => observer.disconnect();
  }, [map, onMap]);
  return null;
}

/** Map taps: add a corner while drawing, otherwise clear the selection. */
function MapClicks({ drawing, onPoint, onBackground }: { drawing: boolean; onPoint: (p: LatLng) => void; onBackground: () => void }) {
  const map = useMapEvents({
    click(e) {
      if (drawing) onPoint({ lat: e.latlng.lat, lng: e.latlng.lng });
      else onBackground();
    },
  });
  useEffect(() => {
    map.getContainer().style.cursor = drawing ? 'crosshair' : '';
  }, [drawing, map]);
  return null;
}

/** A field's outline as a tiny thumbnail, so fields are recognisable in the list. */
function FieldShape({ points, color, className }: { points: LatLng[]; color: string; className?: string }) {
  const path = useMemo(() => {
    if (points.length < 3) return '';
    const kx = Math.cos(((centroid(points)?.lat ?? 0) * Math.PI) / 180);
    const xs = points.map((p) => p.lng * kx);
    const ys = points.map((p) => -p.lat);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const span = Math.max(maxX - minX, maxY - minY) || 1;
    const ox = (span - (maxX - minX)) / 2;
    const oy = (span - (maxY - minY)) / 2;
    return (
      xs
        .map((x, i) => `${i === 0 ? 'M' : 'L'}${(4 + ((x - minX + ox) / span) * 32).toFixed(1)},${(4 + ((ys[i] - minY + oy) / span) * 32).toFixed(1)}`)
        .join(' ') + ' Z'
    );
  }, [points]);
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <path d={path} fill={color} fillOpacity={0.2} stroke={color} strokeWidth={2.5} strokeLinejoin="round" />
    </svg>
  );
}

function StatTile({
  icon,
  label,
  value,
  tone = 'default',
  loading,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'good' | 'alert';
  loading?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-2.5 rounded-xl border bg-card p-2.5 shadow-soft sm:gap-3 sm:p-3',
        tone === 'alert' && 'border-destructive/40 bg-destructive/[0.06]',
        tone === 'good' && 'border-primary/30'
      )}
    >
      <div
        className={cn(
          'icon-tile h-9 w-9 sm:h-10 sm:w-10',
          tone === 'alert' ? 'bg-destructive/15 text-destructive' : tone === 'good' ? 'bg-primary/15 text-primary' : 'bg-secondary text-secondary-foreground'
        )}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div className="truncate text-xs font-medium text-muted-foreground">{label}</div>
        {loading ? <Skeleton className="mt-1 h-6 w-12" /> : <div className="truncate text-lg font-bold leading-tight sm:text-xl">{value}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------------

export default function AnimalMap() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();

  const fieldsQuery = useMemoFirebase(
    () => (user && firestore ? collection(firestore, 'users', user.uid, FIELDS) : null),
    [user, firestore]
  );
  const animalsQuery = useMemoFirebase(
    () => (user && firestore ? collection(firestore, 'users', user.uid, ANIMALS) : null),
    [user, firestore]
  );
  const { data: fieldRecords, isLoading: areFieldsLoading } = useCollection<FieldRecord>(fieldsQuery);
  const { data: animalRecords, isLoading: areAnimalsLoading } = useCollection<AnimalRecord>(animalsQuery);
  const isLoading = isUserLoading || areFieldsLoading || areAnimalsLoading;

  const fields = useMemo(
    () =>
      (fieldRecords ?? [])
        .filter((f) => Array.isArray(f.points) && f.points.length >= 3)
        .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    [fieldRecords]
  );

  // Re-evaluate "not reporting" every minute.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const located = useMemo<LocatedAnimal[]>(
    () =>
      (animalRecords ?? [])
        .map((record) => {
          const position = animalPosition(record);
          if (!position) return null;
          return {
            record,
            position,
            status: fenceStatus(position, fields, record.fieldId),
            stale: position.live && (!position.at || now - position.at.getTime() > STALE_AFTER_MS),
          };
        })
        .filter((a): a is LocatedAnimal => a !== null)
        // Animals outside their field first, then by tag.
        .sort(
          (a, b) =>
            Number(b.status === 'outside') - Number(a.status === 'outside') ||
            a.record.tagId.localeCompare(b.record.tagId)
        ),
    [animalRecords, fields, now]
  );

  const totalAnimals = animalRecords?.length ?? 0;
  const unlocatedCount = totalAnimals - located.length;
  const outsideCount = located.filter((a) => a.status === 'outside').length;
  const collaredCount = (animalRecords ?? []).filter((a) => a.collarId).length;
  const totalHectares = fields.reduce((sum, f) => sum + areaHectares(f.points), 0);

  // ---- view state -------------------------------------------------------------------------------
  const [basemap, setBasemap] = useState<Basemap>('map');
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'animals' | 'fields'>('animals');
  const [myLocation, setMyLocation] = useState<LatLng | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [leafletMap, setLeafletMap] = useState<L.Map | null>(null);
  const focusOn = (points: LatLng[], zoom?: number) => setFocus({ key: Date.now(), points, zoom });

  const visible = useMemo(
    () =>
      located.filter(
        (a) =>
          (filter === 'all' ||
            (filter === 'outside' && a.status === 'outside') ||
            (filter === 'collared' && a.position.live)) &&
          (!search.trim() || a.record.tagId.toLowerCase().includes(search.trim().toLowerCase()))
      ),
    [located, filter, search]
  );
  const selected = located.find((a) => a.record.id === selectedId) ?? null;

  const allPoints = () => [...fields.flatMap((f) => f.points), ...located.map((a) => a.position)];

  // Once the data is in: frame everything, and open the tab that needs attention.
  const framed = useRef(false);
  useEffect(() => {
    if (framed.current || isLoading || !fieldRecords || !animalRecords) return;
    framed.current = true;
    const points = allPoints();
    if (points.length > 0) focusOn(points);
    setTab(fields.length === 0 ? 'fields' : 'animals');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, fieldRecords, animalRecords]);

  const locate = (onFound: (p: LatLng, accuracy: number) => void) => {
    if (!('geolocation' in navigator)) {
      toast({ variant: 'destructive', title: t('animalMap.locate.unavailable') });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setMyLocation(p);
        onFound(p, pos.coords.accuracy);
      },
      () => toast({ variant: 'destructive', title: t('animalMap.locate.failed') }),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 }
    );
  };

  const selectAnimal = (a: LocatedAnimal) => {
    setSelectedId(a.record.id);
    setTab('animals');
    focusOn([a.position], 18);
  };

  // ---- drawing ----------------------------------------------------------------------------------
  const [draft, setDraft] = useState<{ fieldId?: string; points: LatLng[]; color: string } | null>(null);
  const [dialog, setDialog] = useState<FieldDialog>({ open: false, name: '', color: FIELD_COLORS[0], points: [] });
  const [fieldToDelete, setFieldToDelete] = useState<FieldRecord | null>(null);
  const basemapBeforeDrawing = useRef<Basemap>('map');

  const beginDraft = (next: { fieldId?: string; points: LatLng[]; color: string }) => {
    setSelectedId(null);
    basemapBeforeDrawing.current = basemap;
    // Field edges (tree lines, tracks, fences) are far easier to see on satellite imagery.
    setBasemap('satellite');
    setDraft(next);
  };

  const endDraft = () => {
    setDraft(null);
    setBasemap(basemapBeforeDrawing.current);
  };

  const startDrawing = () => beginDraft({ points: [], color: FIELD_COLORS[fields.length % FIELD_COLORS.length] });

  const startReshaping = (field: FieldRecord) => {
    beginDraft({ fieldId: field.id, points: field.points, color: field.color ?? FIELD_COLORS[0] });
    focusOn(field.points);
  };

  const addCorner = (p: LatLng) => setDraft((d) => (d ? { ...d, points: [...d.points, p] } : d));

  const addMyLocationAsCorner = () =>
    locate((p, accuracy) => {
      addCorner(p);
      focusOn([p], 18);
      toast({ title: t('animalMap.draw.cornerAdded', { meters: Math.round(accuracy) }) });
    });

  const finishDrawing = () => {
    if (!draft || draft.points.length < 3) return;
    const existing = draft.fieldId ? fields.find((f) => f.id === draft.fieldId) : undefined;
    setDialog({ open: true, name: existing?.name ?? '', color: draft.color, points: draft.points, fieldId: draft.fieldId });
  };

  const openRename = (field: FieldRecord) =>
    setDialog({ open: true, name: field.name, color: field.color ?? FIELD_COLORS[0], points: field.points, fieldId: field.id });

  const onWriteError = () =>
    toast({ variant: 'destructive', title: t('animalMap.toast.error.title'), description: t('animalMap.toast.error.description') });

  const saveField = () => {
    if (!user || !firestore) return;
    const name = dialog.name.trim();
    if (!name || dialog.points.length < 3) return;
    const field = { name, points: dialog.points, color: dialog.color };
    if (dialog.fieldId) updateField(firestore, user.uid, dialog.fieldId, field, onWriteError);
    else addField(firestore, user.uid, field, onWriteError);
    toast({ title: t('animalMap.toast.saved', { name }) });
    setDialog((d) => ({ ...d, open: false }));
    if (draft) endDraft();
    setTab('fields');
  };

  const confirmDelete = () => {
    if (!fieldToDelete || !user || !firestore) return;
    deleteField(firestore, user.uid, fieldToDelete.id, onWriteError);
    toast({ title: t('animalMap.toast.deleted', { name: fieldToDelete.name }) });
    setFieldToDelete(null);
  };

  // ---- labels -----------------------------------------------------------------------------------
  const typeLabel = (type: string) => {
    const key = `animalTypes.${type?.toLowerCase()}`;
    const label = t(key);
    return label === key ? type : label;
  };
  const fieldName = (id?: string | null) => fields.find((f) => f.id === id)?.name;
  const statusText = (s: FenceStatus) =>
    s === 'outside' ? t('animalMap.status.outside') : s === 'inside' ? t('animalMap.status.inside') : t('animalMap.status.noFence');
  const seenText = (a: LocatedAnimal) =>
    a.position.live && a.position.at
      ? t('animalMap.lastSeen', { time: formatDistanceToNow(a.position.at, { addSuffix: true }) })
      : t('animalMap.manualLocation');

  const drawHint = !draft
    ? ''
    : draft.points.length === 0
    ? t('animalMap.draw.step.start')
    : draft.points.length < 3
    ? t('animalMap.draw.step.next', { count: draft.points.length })
    : t('animalMap.draw.step.ready', { hectares: areaHectares(draft.points).toFixed(2) });

  const isEmpty = !isLoading && fields.length === 0 && located.length === 0;

  // ---- render -----------------------------------------------------------------------------------
  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight sm:text-3xl">
            <span className="icon-tile h-11 w-11 bg-primary/10 text-primary sm:h-12 sm:w-12 [&_svg]:h-6 [&_svg]:w-6">
              <Fence />
            </span>
            {t('animalMap.title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground sm:text-base">{t('animalMap.description')}</p>
        </div>
        {!draft && (
          <Button size="lg" className="w-full shadow-md sm:w-auto" onClick={startDrawing} disabled={isLoading || !user}>
            <Plus /> {t('animalMap.fields.add')}
          </Button>
        )}
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4">
        <StatTile loading={isLoading} icon={<Fence />} label={t('animalMap.stats.fields')} value={fields.length} />
        <StatTile
          loading={isLoading}
          icon={<Maximize2 />}
          label={t('animalMap.stats.area')}
          value={
            <>
              {totalHectares.toFixed(totalHectares < 10 ? 1 : 0)} <span className="text-sm font-medium text-muted-foreground">ha</span>
            </>
          }
        />
        <StatTile
          loading={isLoading}
          icon={<Radio />}
          label={t('animalMap.stats.tracked')}
          value={
            <>
              {collaredCount}
              <span className="text-sm font-medium text-muted-foreground"> / {totalAnimals}</span>
            </>
          }
        />
        <StatTile
          loading={isLoading}
          tone={outsideCount > 0 ? 'alert' : 'good'}
          icon={outsideCount > 0 ? <ShieldAlert /> : <ShieldCheck />}
          label={outsideCount > 0 ? t('animalMap.stats.outside') : t('animalMap.stats.allSafe')}
          value={outsideCount > 0 ? outsideCount : located.length}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Map */}
        <Card className="relative overflow-hidden rounded-2xl shadow-lift">
          <div className="relative h-[62svh] min-h-[320px] max-h-[760px] sm:h-[60svh] md:min-h-[440px] xl:h-[calc(100dvh-19rem)] xl:max-h-none xl:min-h-[560px]">
            {isLoading ? (
              <Skeleton className="h-full w-full rounded-none" />
            ) : (
              <MapContainer
                center={[COUNTRY_VIEW.center.lat, COUNTRY_VIEW.center.lng]}
                zoom={COUNTRY_VIEW.zoom}
                scrollWheelZoom
                zoomControl={false}
                className="h-full w-full"
              >
                <TileLayer key={basemap} {...TILES[basemap]} />
                <FocusController focus={focus} />
                <ResizeWatcher onMap={setLeafletMap} />
                <MapClicks drawing={!!draft} onPoint={addCorner} onBackground={() => setSelectedId(null)} />

                {fields
                  .filter((f) => f.id !== draft?.fieldId)
                  .map((field) => (
                    <Polygon
                      key={field.id}
                      positions={field.points.map((p) => [p.lat, p.lng] as [number, number])}
                      pathOptions={{
                        color: field.color ?? FIELD_COLORS[0],
                        weight: 2.5,
                        fillOpacity: basemap === 'satellite' ? 0.12 : 0.18,
                      }}
                      eventHandlers={{ click: () => !draft && focusOn(field.points) }}
                    >
                      {!draft && (
                        <Tooltip permanent direction="center" className="field-label">
                          {field.name}
                        </Tooltip>
                      )}
                    </Polygon>
                  ))}

                {draft && draft.points.length > 0 && (
                  <>
                    {draft.points.length >= 3 ? (
                      <Polygon
                        positions={draft.points.map((p) => [p.lat, p.lng] as [number, number])}
                        pathOptions={{ color: draft.color, weight: 3, dashArray: '8 6', fillOpacity: 0.25 }}
                      />
                    ) : (
                      <Polyline
                        positions={draft.points.map((p) => [p.lat, p.lng] as [number, number])}
                        pathOptions={{ color: draft.color, weight: 3, dashArray: '8 6' }}
                      />
                    )}
                    {draft.points.map((p, i) => (
                      <Marker
                        key={i}
                        position={[p.lat, p.lng]}
                        icon={vertexIcon(draft.color, i === 0)}
                        draggable
                        zIndexOffset={i === 0 ? 1000 : 0}
                        eventHandlers={{
                          click: () => i === 0 && finishDrawing(),
                          dragend: (e) => {
                            const ll = (e.target as L.Marker).getLatLng();
                            setDraft((d) =>
                              d ? { ...d, points: d.points.map((q, j) => (j === i ? { lat: ll.lat, lng: ll.lng } : q)) } : d
                            );
                          },
                        }}
                      />
                    ))}
                  </>
                )}

                {myLocation && (
                  <CircleMarker
                    center={[myLocation.lat, myLocation.lng]}
                    radius={8}
                    pathOptions={{ color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }}
                  >
                    <Tooltip direction="top">{t('animalMap.youAreHere')}</Tooltip>
                  </CircleMarker>
                )}

                {!draft &&
                  visible.map((a) => (
                    <Marker
                      key={a.record.id}
                      position={[a.position.lat, a.position.lng]}
                      icon={animalIcon(a, a.record.id === selectedId)}
                      zIndexOffset={a.record.id === selectedId ? 2000 : a.status === 'outside' ? 1000 : 0}
                      eventHandlers={{ click: () => selectAnimal(a) }}
                    >
                      <Tooltip direction="top">
                        <span className="font-semibold">{a.record.tagId}</span> · {statusText(a.status)}
                      </Tooltip>
                    </Marker>
                  ))}
              </MapContainer>
            )}

            {/* Filter chips */}
            {!isLoading && !draft && located.length > 0 && (
              <div className="absolute left-2 top-2 z-[400] flex max-w-[calc(100%-4.5rem)] gap-0.5 overflow-x-auto rounded-full border bg-background/90 p-1 shadow-md backdrop-blur sm:left-3 sm:top-3 sm:gap-1">
                {(['all', 'outside', 'collared'] as Filter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilter(f)}
                    className={cn(
                      'shrink-0 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-semibold transition-colors sm:px-3',
                      filter === f ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {t(`animalMap.filter.${f}`)}
                    {f === 'outside' && outsideCount > 0 && (
                      <span className={cn('ml-1.5 rounded-full px-1.5', filter === f ? 'bg-white/25' : 'bg-destructive text-destructive-foreground')}>
                        {outsideCount}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {/* Map buttons */}
            {!isLoading && (
              <div className="absolute right-2 top-2 z-[400] flex flex-col gap-2 sm:right-3 sm:top-3">
                {/* Pinch zooms on touch screens; these are for mouse and trackpad users */}
                <div className="hidden flex-col overflow-hidden rounded-full border bg-background/95 shadow-md backdrop-blur [@media(hover:hover)]:flex">
                  <button type="button" onClick={() => leafletMap?.zoomIn()} className="flex h-11 w-11 items-center justify-center hover:bg-muted" aria-label={t('animalMap.controls.zoomIn')}>
                    <Plus className="h-4 w-4" />
                  </button>
                  <span className="mx-2 h-px bg-border" />
                  <button type="button" onClick={() => leafletMap?.zoomOut()} className="flex h-11 w-11 items-center justify-center hover:bg-muted" aria-label={t('animalMap.controls.zoomOut')}>
                    <Minus className="h-4 w-4" />
                  </button>
                </div>
                <Button
                  size="icon"
                  variant="secondary"
                  className="h-11 w-11 rounded-full bg-background/95 shadow-md backdrop-blur hover:bg-background"
                  onClick={() => setBasemap((b) => (b === 'map' ? 'satellite' : 'map'))}
                  aria-label={t('animalMap.controls.basemap')}
                  title={basemap === 'map' ? t('animalMap.controls.satellite') : t('animalMap.controls.streets')}
                >
                  <Layers />
                </Button>
                <Button
                  size="icon"
                  variant="secondary"
                  className="h-11 w-11 rounded-full bg-background/95 shadow-md backdrop-blur hover:bg-background"
                  onClick={() => {
                    const points = allPoints();
                    if (points.length) focusOn(points);
                  }}
                  aria-label={t('animalMap.controls.fitAll')}
                  title={t('animalMap.controls.fitAll')}
                >
                  <Maximize2 />
                </Button>
                <Button
                  size="icon"
                  variant="secondary"
                  className="h-11 w-11 rounded-full bg-background/95 shadow-md backdrop-blur hover:bg-background"
                  onClick={() => locate((p) => focusOn([p], 16))}
                  aria-label={t('animalMap.locate.button')}
                  title={t('animalMap.locate.button')}
                >
                  <LocateFixed />
                </Button>
              </div>
            )}

            {/* First-run guide */}
            {isEmpty && !draft && (
              <div className="absolute inset-0 z-[400] flex items-center justify-center overflow-y-auto bg-background/40 p-3 backdrop-blur-[2px]">
                <div className="my-auto max-w-sm rounded-2xl border bg-card p-5 text-center shadow-lift sm:p-6">
                  <div className="mx-auto mb-3 icon-tile h-14 w-14 bg-primary/10 text-primary [&_svg]:h-7 [&_svg]:w-7">
                    <Fence />
                  </div>
                  <h2 className="text-lg font-bold">{t('animalMap.empty.title')}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{t('animalMap.empty.description')}</p>
                  <div className="mt-4 flex flex-col gap-2">
                    <Button onClick={startDrawing}>
                      <Plus /> {t('animalMap.fields.add')}
                    </Button>
                    <Button variant="outline" onClick={() => locate((p) => focusOn([p], 16))}>
                      <LocateFixed /> {t('animalMap.empty.findMe')}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Drawing panel */}
            {draft && (
              <div className="absolute inset-x-2 bottom-2 z-[400] mx-auto max-w-xl rounded-2xl border bg-background/95 p-3 shadow-lift backdrop-blur sm:inset-x-3 sm:bottom-3 sm:p-4">
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white shadow"
                    style={{ background: draft.color }}
                  >
                    {draft.points.length}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {draft.fieldId ? t('animalMap.draw.editingTitle') : t('animalMap.draw.title')}
                    </p>
                    <p className="text-xs text-muted-foreground sm:text-sm">{drawHint}</p>
                  </div>
                  <Button size="icon" variant="ghost" className="-mr-2 -mt-2" onClick={endDraft} aria-label={t('common.cancel')}>
                    <X />
                  </Button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]">
                  <Button variant="outline" className="col-span-2 h-11 sm:col-span-1" onClick={addMyLocationAsCorner}>
                    <Crosshair /> {t('animalMap.draw.myLocation')}
                  </Button>
                  <Button
                    variant="outline"
                    className="h-11"
                    disabled={draft.points.length === 0}
                    onClick={() => setDraft((d) => (d ? { ...d, points: d.points.slice(0, -1) } : d))}
                  >
                    <Undo2 /> {t('animalMap.draw.undo')}
                  </Button>
                  <Button className="h-11" disabled={draft.points.length < 3} onClick={finishDrawing}>
                    <Check /> {t('animalMap.draw.finishShort')}
                  </Button>
                </div>
              </div>
            )}

            {/* Selected animal */}
            {selected && !draft && (
              <div className="absolute inset-x-2 bottom-2 z-[400] mx-auto max-w-md rounded-2xl border bg-background/95 p-3 shadow-lift backdrop-blur sm:inset-x-3 sm:bottom-3 sm:p-4">
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-[3px] bg-white text-2xl"
                    style={{ borderColor: statusColor[selected.status] }}
                  >
                    {emojiFor(selected.record.animalType)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-bold">{selected.record.tagId}</span>
                      <Badge
                        variant={selected.status === 'outside' ? 'destructive' : 'secondary'}
                        className={selected.status === 'inside' ? 'bg-primary/15 text-primary hover:bg-primary/15' : ''}
                      >
                        {statusText(selected.status)}
                      </Badge>
                    </div>
                    <p className="truncate text-sm text-muted-foreground">
                      {typeLabel(selected.record.animalType)}
                      {fieldName(selected.record.fieldId) ? ` · ${fieldName(selected.record.fieldId)}` : ''}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        {selected.position.live ? <Radio className="h-3.5 w-3.5" /> : <PawPrint className="h-3.5 w-3.5" />}
                        {seenText(selected)}
                      </span>
                      {typeof selected.record.lastPosition?.battery === 'number' && (
                        <span
                          className={cn(
                            'flex items-center gap-1',
                            selected.record.lastPosition.battery <= LOW_BATTERY && 'font-semibold text-destructive'
                          )}
                        >
                          {selected.record.lastPosition.battery <= LOW_BATTERY ? (
                            <BatteryLow className="h-3.5 w-3.5" />
                          ) : (
                            <BatteryMedium className="h-3.5 w-3.5" />
                          )}
                          {Math.round(selected.record.lastPosition.battery)}%
                        </span>
                      )}
                    </div>
                  </div>
                  <Button size="icon" variant="ghost" className="-mr-2 -mt-2" onClick={() => setSelectedId(null)} aria-label={t('common.cancel')}>
                    <X />
                  </Button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button asChild className="h-11">
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${selected.position.lat},${selected.position.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Navigation /> {t('animalMap.selected.directions')}
                    </a>
                  </Button>
                  <Button asChild variant="outline" className="h-11">
                    <Link href="/animals">
                      <Pencil /> {t('animalMap.selected.edit')}
                    </Link>
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Side panel */}
        <Card className="flex flex-col overflow-hidden rounded-2xl xl:h-[calc(100dvh-19rem)] xl:min-h-[560px]">
          <Tabs value={tab} onValueChange={(v) => setTab(v as 'animals' | 'fields')} className="flex min-h-0 flex-1 flex-col">
            <div className="border-b p-3">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="animals" className="gap-2">
                  {t('animalMap.tabs.animals')}
                  <span className={cn('rounded-full px-1.5 text-xs', outsideCount > 0 ? 'bg-destructive text-destructive-foreground' : 'bg-muted-foreground/15')}>
                    {outsideCount > 0 ? outsideCount : located.length}
                  </span>
                </TabsTrigger>
                <TabsTrigger value="fields" className="gap-2">
                  {t('animalMap.tabs.fields')}
                  <span className="rounded-full bg-muted-foreground/15 px-1.5 text-xs">{fields.length}</span>
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Animals */}
            <TabsContent value="animals" className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
              {located.length > 5 && (
                <div className="relative border-b p-3">
                  <Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t('animalMap.animals.search')}
                    className="pl-9"
                  />
                </div>
              )}
              <div className="max-h-[70svh] min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3 xl:max-h-none">
                {isLoading ? (
                  Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)
                ) : visible.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                    <PawPrint className="h-8 w-8 text-muted-foreground/50" />
                    <p className="text-sm text-muted-foreground">
                      {located.length === 0 ? t('animalMap.noData') : t('animalMap.animals.noMatch')}
                    </p>
                    {located.length === 0 && (
                      <Button asChild variant="outline" size="sm" className="mt-1">
                        <Link href="/animals">{t('animalMap.animals.goToAnimals')}</Link>
                      </Button>
                    )}
                  </div>
                ) : (
                  visible.map((a) => (
                    <button
                      key={a.record.id}
                      type="button"
                      onClick={() => selectAnimal(a)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-xl border border-transparent p-2.5 text-left transition-colors hover:bg-muted/60',
                        a.record.id === selectedId && 'border-primary/40 bg-primary/[0.07]',
                        a.status === 'outside' && a.record.id !== selectedId && 'bg-destructive/[0.06]'
                      )}
                    >
                      <span
                        className={cn(
                          'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-[3px] bg-white text-lg',
                          !a.position.live && 'border-dashed',
                          a.stale && 'grayscale opacity-70'
                        )}
                        style={{ borderColor: statusColor[a.status] }}
                      >
                        {emojiFor(a.record.animalType)}
                        {a.position.live && !a.stale && (
                          <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-green-500" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{a.record.tagId}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {fieldName(a.record.fieldId) ?? typeLabel(a.record.animalType)} · {seenText(a)}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        {a.status === 'outside' && <Badge variant="destructive">{t('animalMap.status.outsideShort')}</Badge>}
                        {a.stale && <Badge variant="secondary">{t('animalMap.status.notReporting')}</Badge>}
                        {typeof a.record.lastPosition?.battery === 'number' && a.record.lastPosition.battery <= LOW_BATTERY && (
                          <span className="flex items-center gap-0.5 text-xs font-semibold text-destructive">
                            <BatteryLow className="h-3.5 w-3.5" />
                            {Math.round(a.record.lastPosition.battery)}%
                          </span>
                        )}
                      </span>
                    </button>
                  ))
                )}
                {!isLoading && unlocatedCount > 0 && (
                  <p className="px-2 pt-2 text-xs text-muted-foreground">{t('animalMap.animals.unlocatedNote', { count: unlocatedCount })}</p>
                )}
              </div>
            </TabsContent>

            {/* Fields */}
            <TabsContent value="fields" className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
              <div className="max-h-[70svh] min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3 xl:max-h-none">
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)
                ) : fields.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                    <Fence className="h-8 w-8 text-muted-foreground/50" />
                    <p className="text-sm text-muted-foreground">{t('animalMap.fields.empty')}</p>
                    <Button size="sm" className="mt-1" onClick={startDrawing} disabled={!!draft}>
                      <Plus /> {t('animalMap.fields.add')}
                    </Button>
                  </div>
                ) : (
                  fields.map((field) => {
                    const color = field.color ?? FIELD_COLORS[0];
                    const count = located.filter((a) => isInsidePolygon(a.position, field.points)).length;
                    const assigned = (animalRecords ?? []).filter((a) => a.fieldId === field.id).length;
                    return (
                      <div key={field.id} className="flex items-center gap-2 rounded-xl p-2 transition-colors hover:bg-muted/60">
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          onClick={() => focusOn(field.points)}
                        >
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-muted/70">
                            <FieldShape points={field.points} color={color} className="h-10 w-10" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold">{field.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {t('animalMap.fields.summaryShort', { hectares: areaHectares(field.points).toFixed(2), count })}
                              {assigned > 0 && ` · ${t('animalMap.fields.assigned', { count: assigned })}`}
                            </span>
                          </span>
                        </button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" disabled={!!draft} aria-label={t('animalMap.fields.options')}>
                              <MoreVertical />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => startReshaping(field)}>
                              <Pencil className="mr-2 h-4 w-4" /> {t('animalMap.fields.reshape')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => openRename(field)}>
                              <Type className="mr-2 h-4 w-4" /> {t('animalMap.fields.rename')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setFieldToDelete(field)}>
                              <Trash2 className="mr-2 h-4 w-4" /> {t('common.delete')}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    );
                  })
                )}
              </div>
            </TabsContent>
          </Tabs>

          {/* Legend */}
          <div className="flex flex-wrap gap-x-3 gap-y-1 border-t px-4 py-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: statusColor.inside }} />{t('animalMap.legend.inside')}</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: statusColor.outside }} />{t('animalMap.legend.outside')}</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-green-500" />{t('animalMap.legend.live')}</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-dashed border-muted-foreground" />{t('animalMap.legend.manual')}</span>
          </div>
        </Card>
      </div>

      {/* Name / colour dialog */}
      <Dialog open={dialog.open} onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{dialog.fieldId ? t('animalMap.nameDialog.editTitle') : t('animalMap.nameDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('animalMap.draw.area', { hectares: areaHectares(dialog.points).toFixed(2) })}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveField();
            }}
            className="space-y-5"
          >
            <div className="flex items-center gap-4">
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-muted/70">
                <FieldShape points={dialog.points} color={dialog.color} className="h-14 w-14" />
              </span>
              <div className="flex-1 space-y-2">
                <Label htmlFor="field-name">{t('animalMap.nameDialog.label')}</Label>
                <Input
                  id="field-name"
                  autoFocus
                  maxLength={60}
                  placeholder={t('animalMap.nameDialog.placeholder')}
                  value={dialog.name}
                  onChange={(e) => setDialog((d) => ({ ...d, name: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>{t('animalMap.nameDialog.color')}</Label>
              <div className="flex flex-wrap gap-2">
                {FIELD_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDialog((d) => ({ ...d, color: c }))}
                    className={cn(
                      'flex h-9 w-9 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition-transform active:scale-95',
                      dialog.color === c && 'ring-2 ring-foreground'
                    )}
                    style={{ background: c }}
                    aria-label={c}
                  >
                    {dialog.color === c && <Check className="h-4 w-4 text-white" />}
                  </button>
                ))}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setDialog((d) => ({ ...d, open: false }))}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={!dialog.name.trim()}>
                {t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!fieldToDelete} onOpenChange={(open) => !open && setFieldToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.areYouSure')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('animalMap.deleteDialog.description', { name: fieldToDelete?.name ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
