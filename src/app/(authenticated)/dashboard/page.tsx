'use client';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import {
  Bell,
  Tractor,
  Rabbit,
  PlusCircle,
  Sun,
  Cloud,
  CloudRain,
  CloudSun,
  HeartPulse,
  Sprout,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import Image from 'next/image';
import { PlaceHolderImages } from '@/lib/placeholder-images';
import {
  useAuth,
  useCollection,
  useFirestore,
  useMemoFirebase,
} from '@/firebase';
import { collection, query, where } from 'firebase/firestore';
import { Skeleton } from '@/components/ui/skeleton';
import { useMemo, useState, useEffect } from 'react';
import { format, addMonths } from 'date-fns';
import { generateWeatherForecast } from '@/ai/flows/generate-weather-forecast';
import type { WeatherForecast } from '@/ai/types';
import { useLanguage } from '@/contexts/language-context';

type Crop = {
  id: string;
  userId: string;
  cropType: string;
  plantingDate: string;
  expectedHarvestDate: string;
};

const chartConfig = {
  desktop: {
    label: 'Crops',
    color: 'hsl(var(--primary))',
  },
} satisfies ChartConfig;

const weatherIcons: { [key: string]: React.ElementType } = {
  sunny: Sun,
  cloudy: Cloud,
  rainy: CloudRain,
  'partly-cloudy': CloudSun,
};

const weatherTileStyles: { [key: string]: string } = {
  sunny: 'bg-accent/15 text-accent',
  'partly-cloudy': 'bg-accent/10 text-accent',
  cloudy: 'bg-muted text-muted-foreground',
  rainy: 'bg-primary/10 text-primary',
};

export default function DashboardPage() {
  const { t } = useLanguage();
  const farmImage = PlaceHolderImages.find((p) => p.id === 'hero-farm');
  const { user } = useAuth();
  const firestore = useFirestore();

  const [forecast, setForecast] = useState<WeatherForecast[] | null>(null);
  const [isForecastLoading, setIsForecastLoading] = useState(true);

  useEffect(() => {
    const fetchWeather = async () => {
      setIsForecastLoading(true);
      // Hardcoded Lusaka coordinates for now
      const lat = -15.416667;
      const lon = 28.283333;
      try {
        const weatherData = await generateWeatherForecast(lat, lon);
        setForecast(weatherData);
      } catch (error) {
        console.error('Failed to fetch weather forecast:', error);
        setForecast([
          {
            day: 'Today',
            description: 'Could not load',
            temp: '--°C',
            condition: 'cloudy',
          },
          {
            day: 'Tomorrow',
            description: 'Could not load',
            temp: '--°C',
            condition: 'cloudy',
          },
          {
            day: 'Next Day',
            description: 'Could not load',
            temp: '--°C',
            condition: 'cloudy',
          },
        ]);
      } finally {
        setIsForecastLoading(false);
      }
    };
    fetchWeather();
  }, []);

  const cropsQuery = useMemoFirebase(
    () =>
      user && firestore
        ? collection(firestore, 'users', user.uid, 'crop_tracking')
        : null,
    [user, firestore]
  );
  const { data: crops, isLoading: areCropsLoading } =
    useCollection<Crop>(cropsQuery);

  const animalsQuery = useMemoFirebase(
    () =>
      user && firestore
        ? collection(firestore, 'users', user.uid, 'animal_tracking')
        : null,
    [user, firestore]
  );
  const { data: animals, isLoading: areAnimalsLoading } =
    useCollection(animalsQuery);

  const remindersQuery = useMemoFirebase(
    () =>
      user && firestore
        ? query(
            collection(firestore, 'users', user.uid, 'reminders'),
            where('isCompleted', '==', false)
          )
        : null,
    [user, firestore]
  );
  const { data: reminders, isLoading: areRemindersLoading } =
    useCollection(remindersQuery);

  const isLoading =
    areCropsLoading || areAnimalsLoading || areRemindersLoading;

  const yieldChartData = useMemo(() => {
    if (!crops || crops.length === 0) {
      return [];
    }

    const now = new Date();
    const nextSixMonths = Array.from({ length: 6 }, (_, i) =>
      addMonths(now, i)
    );

    const monthlyHarvests: { [key: string]: number } = nextSixMonths.reduce(
      (acc, date) => {
        acc[format(date, 'MMM')] = 0;
        return acc;
      },
      {} as { [key: string]: number }
    );

    crops.forEach((crop) => {
      try {
        const harvestDate = new Date(crop.expectedHarvestDate);
        if (harvestDate >= now && harvestDate < addMonths(now, 6)) {
          const month = format(harvestDate, 'MMM');
          if (month in monthlyHarvests) {
            monthlyHarvests[month]++;
          }
        }
      } catch (e) {
        console.error('Invalid date for crop:', crop);
      }
    });

    return Object.entries(monthlyHarvests).map(([month, count]) => ({
      month,
      desktop: count,
    }));
  }, [crops]);

  return (
    <div className="flex flex-col gap-6">
      {/* Hero banner */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary via-primary to-[hsl(124_43%_28%)] p-6 text-primary-foreground shadow-lift sm:p-8">
        <Sprout
          aria-hidden
          className="pointer-events-none absolute -right-6 -top-6 h-40 w-40 rotate-12 text-primary-foreground/10 sm:h-56 sm:w-56"
        />
        <div className="pointer-events-none absolute -bottom-16 right-24 h-48 w-48 rounded-full bg-accent/25 blur-3xl" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl space-y-2">
            <h1 className="text-3xl font-bold sm:text-4xl">
              {t('dashboard.title')}
            </h1>
            <p className="text-primary-foreground/85">
              {t('dashboard.description')}
            </p>
          </div>
          <Link href="/farm-doctor" passHref>
            <Button
              variant="destructive"
              size="lg"
              className="w-full animate-shake md:w-auto"
            >
              <HeartPulse /> {t('dashboard.farmDoctorButton')}
            </Button>
          </Link>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
        <Card className="card-hover">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('dashboard.statCards.totalCrops.title')}</CardTitle>
            <div className="icon-tile bg-primary/10 text-primary">
              <Tractor />
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <>
                <div className="text-3xl font-bold">
                  {crops?.length ?? 0} {t('dashboard.statCards.totalCrops.unit')}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('dashboard.statCards.totalCrops.description')}
                </p>
              </>
            )}
          </CardContent>
        </Card>
        <Card className="card-hover">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t('dashboard.statCards.livestockCount.title')}
            </CardTitle>
            <div className="icon-tile bg-secondary text-secondary-foreground">
              <Rabbit />
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <>
                <div className="text-3xl font-bold">
                  {animals?.length ?? 0} {t('dashboard.statCards.livestockCount.unit')}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('dashboard.statCards.livestockCount.description')}
                </p>
              </>
            )}
          </CardContent>
        </Card>
        <Card className="card-hover">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t('dashboard.statCards.upcomingTasks.title')}
            </CardTitle>
            <div className="icon-tile bg-accent/15 text-accent">
              <Bell />
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <>
                <div className="text-3xl font-bold">
                  {reminders?.length ?? 0} {t('dashboard.statCards.upcomingTasks.unit')}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('dashboard.statCards.upcomingTasks.description')}
                </p>
              </>
            )}
          </CardContent>
        </Card>
        <div className="flex flex-col justify-center gap-4 rounded-xl border border-dashed border-primary/30 bg-card/50 p-4">
          <Link href="/crops" passHref>
            <Button className="w-full">
              <PlusCircle /> {t('dashboard.addNewCropButton')}
            </Button>
          </Link>
          <Link href="/animals" passHref>
            <Button variant="secondary" className="w-full">
              <PlusCircle /> {t('dashboard.addNewAnimalButton')}
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('dashboard.yieldProjection.title')}</CardTitle>
            <CardDescription>
              {t('dashboard.yieldProjection.description')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[250px] w-full" />
            ) : yieldChartData.length > 0 &&
              yieldChartData.some((d) => d.desktop > 0) ? (
              <ChartContainer config={chartConfig} className="h-[250px] w-full">
                <BarChart accessibilityLayer data={yieldChartData}>
                  <CartesianGrid vertical={false} strokeDasharray="4 4" />
                  <XAxis
                    dataKey="month"
                    tickLine={false}
                    tickMargin={10}
                    axisLine={false}
                  />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
                  <ChartTooltip
                    cursor={false}
                    content={<ChartTooltipContent hideLabel />}
                  />
                  <Bar
                    dataKey="desktop"
                    fill="var(--color-desktop)"
                    radius={[8, 8, 0, 0]}
                    maxBarSize={48}
                  />
                </BarChart>
              </ChartContainer>
            ) : (
              <div className="flex h-[250px] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-muted/30 text-center text-muted-foreground">
                <Tractor className="mb-2 h-8 w-8 text-primary/40" />
                <p>{t('dashboard.yieldProjection.noData.line1')}</p>
                <p>{t('dashboard.yieldProjection.noData.line2')}</p>
              </div>
            )}
          </CardContent>
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('dashboard.weather.title')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              {isForecastLoading ? (
                <>
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-6 w-24" />
                    <Skeleton className="h-6 w-12" />
                  </div>
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-6 w-24" />
                    <Skeleton className="h-6 w-12" />
                  </div>
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-6 w-24" />
                    <Skeleton className="h-6 w-12" />
                  </div>
                </>
              ) : (
                forecast?.map((weather) => {
                  const Icon = weatherIcons[weather.condition] || Cloud;
                  return (
                    <div
                      key={weather.day}
                      className="flex items-center justify-between gap-3 rounded-lg p-2 transition-colors hover:bg-muted/50"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={cn(
                            'icon-tile',
                            weatherTileStyles[weather.condition] ?? 'bg-muted text-muted-foreground'
                          )}
                        >
                          <Icon />
                        </div>
                        <div className="leading-tight">
                          <div className="font-medium">
                            {t(`dashboard.weather.${weather.day.toLowerCase().replace(/\s+/g, '')}`)}
                          </div>
                          <div className="text-xs text-muted-foreground">{weather.description}</div>
                        </div>
                      </div>
                      <span className="whitespace-nowrap font-semibold tabular-nums">{weather.temp}</span>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
          {farmImage && (
            <div className="group relative h-full min-h-[150px] w-full overflow-hidden rounded-xl shadow-soft">
              <Image
                src={farmImage.imageUrl}
                alt={farmImage.description}
                data-ai-hint={farmImage.imageHint}
                fill
                className="object-cover transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent"></div>
              <div className="absolute bottom-4 left-4 text-primary-foreground">
                <h3 className="font-bold">{t('dashboard.yourFarm.title')}</h3>
                <p className="text-sm">{t('dashboard.yourFarm.description')}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
