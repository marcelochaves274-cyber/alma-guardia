'use client';

import { useState, useEffect, useMemo, useCallback, useRef, useLayoutEffect } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogClose,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useFirestore, useUser } from '@/firebase';
import { APIProvider, Map as GoogleMap, AdvancedMarker, useMap } from '@vis.gl/react-google-maps';
import { collection, getDoc, doc, Timestamp, onSnapshot, GeoPoint } from 'firebase/firestore';
import { Button } from './ui/button';
import { Loader2, MapPin, Eye, ZoomIn, ZoomOut } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import NextImage from 'next/image';
import { Badge } from './ui/badge';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { ScrollArea } from './ui/scroll-area';
import { Label } from './ui/label';
import { Input } from './ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { cn } from '@/lib/utils';
import { SheetFilter } from './sheet-filter';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from '@/hooks/use-mobile';
import { useProfile } from '@/context/profile-context';
import { applyReportAccessQuery, filterByReportAccess, getReportAccess } from '@/utils/report-access';

interface Occurrence {
  id: string;
  occurrenceDate: Date;
  occurrenceType: string;
  occurrenceLocation: string;
  involvedPersonName: string;
  hasVictim?: boolean;
  ambulanceUsed?: boolean | null;
  analysis: 'alta' | 'media' | 'baixa';
  description: string;
  ageGroup: string;
  birthDate: string;
  cpf: string;
  city: string;
  state: string;
  phone: string;
  location?: {
    mapType: 'ludico' | 'geo';
    ludico?: { x: number; y: number };
    geo?: { lat: number; lng: number };
  };
}

interface Cluster {
  occurrences: Occurrence[];
  x: number;
  y: number;
}
interface GeoCluster {
  occurrences: Occurrence[];
  lat: number;
  lng: number;
}

interface ImageRenderMetrics {
  offsetX: number;
  offsetY: number;
  renderedWidth: number;
  renderedHeight: number;
  naturalWidth: number;
  naturalHeight: number;
}

const YEAR_COLORS = ['fill-red-500', 'fill-blue-500', 'fill-green-500', 'fill-orange-500', 'fill-purple-500', 'fill-yellow-500'];

const getYearColor = (year: number, allYears: string[]) => {
  const sortedYears = [...allYears].sort((a,b) => Number(b) - Number(a));
  const index = sortedYears.indexOf(year.toString());
  if (index === -1) return 'fill-gray-500';
  return YEAR_COLORS[index % YEAR_COLORS.length];
};

const analysisMapping: Record<string, { label: string, className: string }> = {
    alta: { label: 'Alta', className: 'bg-red-500 text-white hover:bg-red-600' },
    media: { label: 'Média', className: 'bg-orange-500 text-white hover:bg-orange-600' },
    baixa: { label: 'Baixa', className: 'bg-yellow-500 text-black hover:bg-yellow-600' }
};

const MapBoundsUpdater = ({ points, isMobile }: { points: { lat: number; lng: number }[], isMobile: boolean }) => {
  const map = useMap();

  useLayoutEffect(() => {
    if (!map || points.length === 0) return;

    if (points.length === 1) {
      map.moveCamera({ center: points[0], zoom: 16 });
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    points.forEach(point => bounds.extend(point));
    const padding = isMobile ? 40 : 100;
    map.fitBounds(bounds, padding);
  }, [map, points, isMobile]);

  return null;
};

const ageGroupOptions = [
    { value: 'crianca', label: 'Criança (0-12)' },
    { value: 'adolescente', label: 'Adolescente (13-17)' },
    { value: 'adulto1', label: 'Adulto (18-39)' },
    { value: 'adulto2', label: 'Adulto (40-59)' },
    { value: 'idoso', label: 'Idoso (60+)' },
];

const monthOptions = [
  { value: '0', label: 'Janeiro' },
  { value: '1', label: 'Fevereiro' },
  { value: '2', label: 'Março' },
  { value: '3', label: 'Abril' },
  { value: '4', label: 'Maio' },
  { value: '5', label: 'Junho' },
  { value: '6', label: 'Julho' },
  { value: '7', label: 'Agosto' },
  { value: '8', label: 'Setembro' },
  { value: '9', label: 'Outubro' },
  { value: '10', label: 'Novembro' },
  { value: '11', label: 'Dezembro' },
];

export function MapReport() {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const { profile } = useProfile();
  
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [mapUrl, setMapUrl] = useState<string | null>(null);
  const [isLoadingMap, setIsLoadingMap] = useState(true);
  const [detailedOccurrence, setDetailedOccurrence] = useState<Occurrence | null>(null);
  const [isMapModalOpen, setIsMapModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [activePopoverKey, setActivePopoverKey] = useState<string | null>(null);
  const [activeGeoPopoverKey, setActiveGeoPopoverKey] = useState<string | null>(null);
  const [modalActivePopoverKey, setModalActivePopoverKey] = useState<string | null>(null);

  // Filter states
  const [filterYear, setFilterYear] = useState<string[]>([]);
  const [filterMonths, setFilterMonths] = useState<string[]>([]);
  const [filterType, setFilterType] = useState<string[]>([]);
  const [filterLocation, setFilterLocation] = useState<string[]>([]);
  const [filterName, setFilterName] = useState<string>('');
  const [filterVictim, setFilterVictim] = useState<string>('all');
  const [filterAmbulance, setFilterAmbulance] = useState<string>('all');
  const [filterAnalysis, setFilterAnalysis] = useState<string[]>([]);
  const [filterAgeGroup, setFilterAgeGroup] = useState<string[]>([]);
  
  // Lógica de restrição automática para Perfis Personalizados (Admin mantém acesso total)

  const [mapView, setMapView] = useState<'ludico' | 'geo'>('ludico');

  // Dynamic options for selects
  const [availableYears, setAvailableYears] = useState<string[]>([]);
  const [occurrenceTypes, setOccurrenceTypes] = useState<string[]>([]);
  const [locations, setLocations] = useState<string[]>([]);
  const [isClient, setIsClient] = useState(false);
  const isMobile = useIsMobile();

  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | undefined>(undefined);
  const [naturalImageDimensions, setNaturalImageDimensions] = useState<{width: number, height: number} | null>(null);

  // State for main map
  const [mainMapRenderMetrics, setMainMapRenderMetrics] = useState<ImageRenderMetrics | null>(null);
  const mainMapContainerRef = useRef<HTMLDivElement>(null);

  // State for modal map
  const [transform, setTransform] = useState({ scale: 1, x: 0, y: 0 });
  const [modalImageRenderMetrics, setModalImageRenderMetrics] = useState<ImageRenderMetrics | null>(null);
  const modalMapContainerRef = useRef<HTMLDivElement>(null);
  const [isPanning, setIsPanning] = useState(false);
  const panState = useRef<{ x: number; y: number, startX: number, startY: number } | null>(null);
  const touchState = useRef<{
    pan?: { x: number; y: number; startX: number; startY: number };
    pinch?: { distance: number; scale: number; center: { x: number; y: number } };
  } | null>(null);

  useEffect(() => {
    setIsClient(true);
  }, []);

  const getSettingsDocRef = useCallback((collectionName: string) => {
    if (!firestore || !user) return null;
    return doc(firestore, 'sgs_genius', user.uid, 'settings', collectionName);
  }, [firestore, user]);

  // Fetch dynamic options for filters
  useEffect(() => {
    const fetchSelectOptions = async (docName: string, setData: (data: string[]) => void, field: 'types' | 'locations') => {
      const docRef = getSettingsDocRef(docName);
      if (!docRef) return;
      try {
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          setData((data[field] || []).sort((a: string, b: string) => a.localeCompare(b)));
        }
      } catch (error) {
        console.error(`Error fetching ${docName}:`, error);
      }
    };
    fetchSelectOptions('occurrenceTypes', setOccurrenceTypes, 'types');
    fetchSelectOptions('locations', setLocations, 'locations');
  }, [getSettingsDocRef]);
  
  useEffect(() => {
    const fetchMap = async () => {
      const docRef = getSettingsDocRef('mapDetails');
      if (!docRef) {
        setIsLoadingMap(false);
        return;
      }
      try {
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          setMapUrl(docSnap.data().mapUrl || null);
          setMapCenter(docSnap.data().defaultCenter || undefined);
        }
      } catch (error) {
        console.error("Error fetching map:", error);
      } finally {
        setIsLoadingMap(false);
      }
    };
    fetchMap();
  }, [getSettingsDocRef]);
  
  // Fetch all occurrences with real-time updates
  useEffect(() => {
    if (!user || !firestore) return;
    let unsubscribe = () => {};
    const subscribe = async () => {
      setIsLoading(true);
      const access = await getReportAccess(firestore, user.uid, profile, 'acidentes', 'map-report');
      if (profile && profile !== 'admin' && (!access.allowedLocations.length || !access.allowedTypes.length)) {
        setOccurrences([]);
        setIsLoading(false);
        return;
      }

      const occurrencesCollectionRef = collection(firestore, 'sgs_genius', user.uid, 'chat_messages');
      const occurrencesQuery = applyReportAccessQuery(occurrencesCollectionRef, profile, access, 'occurrenceLocation', 'occurrenceType');
      unsubscribe = onSnapshot(occurrencesQuery, (querySnapshot) => {
      const occurrencesData = filterByReportAccess(
        querySnapshot.docs.map(doc => {
          const data = doc.data();
          const occurrenceDate = data.occurrenceDate instanceof Timestamp 
            ? data.occurrenceDate.toDate() 
            : new Date(0);
          
          let locationData = data.location;
          if (data.mapMarker && !data.location) {
            locationData = {
              mapType: 'ludico',
              ludico: data.mapMarker,
            }
          } else if (locationData?.geo instanceof GeoPoint) {
            locationData.geo = { lat: locationData.geo.latitude, lng: locationData.geo.longitude };
          }

          return {
            id: doc.id,
            ...data,
            occurrenceDate: occurrenceDate,
            location: locationData,
          } as Occurrence;
        }),
        profile,
        access,
        'occurrenceLocation',
        'occurrenceType'
      );
      
      const years = new Set(
        occurrencesData
          .map(occ => occ.occurrenceDate?.getFullYear())
          .filter((year): year is number => !!year)
          .map(String)
      );
      setAvailableYears(Array.from(years).sort((a, b) => Number(b) - Number(a)));
      
      setOccurrences(occurrencesData);
      setIsLoading(false);
      }, (error) => {
        console.error("Error fetching real-time occurrences:", error);
        toast({
            variant: "destructive",
            title: "Erro de conexão",
            description: "Não foi possível buscar as ocorrências em tempo real."
        });
        setIsLoading(false);
      });
    };
    subscribe().catch(error => {
      console.error("Error loading report access:", error);
      setOccurrences([]);
      setIsLoading(false);
    });
    
    return () => unsubscribe();
  }, [user, firestore, toast, profile]);

  const filteredOccurrences = useMemo(() => {
    if (profile && profile !== 'admin' && ![filterYear, filterMonths, filterType, filterLocation, filterAnalysis, filterAgeGroup].some(filter => filter.length > 0) && !filterName && filterVictim === 'all' && filterAmbulance === 'all') return [];
    if (!isClient) return [];
    return occurrences.filter(occ => {
      const occDate = occ.occurrenceDate;
      if (!occDate) return false;

      const yearMatch = filterYear.length === 0 || filterYear.includes(occDate.getFullYear().toString());
      const monthMatch = filterMonths.length === 0 || filterMonths.includes(occDate.getMonth().toString());
      const typeMatch = filterType.length === 0 || filterType.includes(occ.occurrenceType);
      const locationMatch = filterLocation.length === 0 || filterLocation.includes(occ.occurrenceLocation);
      const analysisMatch = filterAnalysis.length === 0 || filterAnalysis.includes(occ.analysis);
      const nameMatch = !filterName || occ.involvedPersonName?.toLowerCase().includes(filterName.toLowerCase());
      const ageGroupMatch = filterAgeGroup.length === 0 || filterAgeGroup.includes(occ.ageGroup);
      const victimMatch = filterVictim === 'all' || (filterVictim === 'without' ? occ.hasVictim === false : occ.hasVictim !== false);
      const ambulanceMatch = filterAmbulance === 'all'
        || (filterAmbulance === 'with' ? occ.ambulanceUsed === true : occ.ambulanceUsed === false);

      const hasMarker = mapView === 'ludico' ? !!occ.location?.ludico : !!occ.location?.geo;

      return yearMatch && monthMatch && typeMatch && locationMatch && analysisMatch && nameMatch && ageGroupMatch && victimMatch && ambulanceMatch && hasMarker;
    });
  }, [occurrences, filterYear, filterMonths, filterType, filterLocation, filterName, filterVictim, filterAmbulance, filterAnalysis, filterAgeGroup, isClient, mapView, profile]);

  const clusters = useMemo(() => {
    if (mapView !== 'ludico') return [];
    const points = filteredOccurrences.filter(occ => occ.location?.ludico);
    const clusters: Cluster[] = [];
    const distanceThreshold = 5; 

    points.forEach(point => {
        let foundCluster = false;
        for (const cluster of clusters) {
            const distance = Math.sqrt(
                Math.pow(cluster.x - (point.location?.ludico?.x || 0), 2) +
                Math.pow(cluster.y - (point.location?.ludico?.y || 0), 2)
            );
            if (distance < distanceThreshold) {
                cluster.occurrences.push(point);
                cluster.x = cluster.occurrences.reduce((sum, occ) => sum + (occ.location?.ludico?.x || 0), 0) / cluster.occurrences.length;
                cluster.y = cluster.occurrences.reduce((sum, occ) => sum + (occ.location?.ludico?.y || 0), 0) / cluster.occurrences.length;
                foundCluster = true;
                break;
            }
        }
        if (!foundCluster && point.location?.ludico) {
            clusters.push({
                occurrences: [point],
                x: point.location.ludico.x,
                y: point.location.ludico.y,
            });
        }
    });

    return clusters;
  }, [filteredOccurrences, mapView]);

  const geoClusters = useMemo(() => {
    if (mapView !== 'geo') return [];
    const points = filteredOccurrences.filter(occ => occ.location?.geo);
    const clusters: GeoCluster[] = [];
    const distanceThreshold = 0.0001;

    points.forEach(point => {
        let foundCluster = false;
        for (const cluster of clusters) {
            const distance = Math.sqrt(
                Math.pow(cluster.lat - (point.location?.geo?.lat || 0), 2) +
                Math.pow(cluster.lng - (point.location?.geo?.lng || 0), 2)
            );
            if (distance < distanceThreshold) {
                cluster.occurrences.push(point);
                cluster.lat = cluster.occurrences.reduce((sum, occ) => sum + (occ.location?.geo?.lat || 0), 0) / cluster.occurrences.length;
                cluster.lng = cluster.occurrences.reduce((sum, occ) => sum + (occ.location?.geo?.lng || 0), 0) / cluster.occurrences.length;
                foundCluster = true;
                break;
            }
        }
        if (!foundCluster && point.location?.geo) {
            clusters.push({
                occurrences: [point],
                lat: point.location.geo.lat,
                lng: point.location.geo.lng,
            });
        }
    });
    return clusters;
  }, [filteredOccurrences, mapView]);
  
  const geoPointsForBounds = useMemo(() => {
    if (mapView !== 'geo') return [];
    return filteredOccurrences
      .map(occ => occ.location?.geo)
      .filter((geo): geo is { lat: number; lng: number } => !!geo);
  }, [filteredOccurrences, mapView]);

  const clearFilters = () => {
    setFilterYear([]);
    setFilterMonths([]);
    setFilterType([]);
    setFilterName('');
    setFilterVictim('all');
    setFilterAmbulance('all');
    setFilterAnalysis([]);
    setFilterAgeGroup([]);
    // Mantém o filtro de local travado se for perfil personalizado, limpa se for admin
    if (!profile || profile === 'admin') {
      setFilterLocation([]);
    }
  }

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    setNaturalImageDimensions({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight });
  };

  const calculateMetrics = useCallback((container: HTMLDivElement | null, naturalDims: {width: number, height: number} | null) => {
    if (!container || !naturalDims) return null;

    const containerWidth = container.clientWidth;
    const containerHeight = container.clientHeight;

    if (containerWidth === 0 || containerHeight === 0) return null;

    const { width: naturalWidth, height: naturalHeight } = naturalDims;
    const imageAspectRatio = naturalWidth / naturalHeight;
    const containerAspectRatio = containerWidth / containerHeight;
    
    let renderedWidth: number;
    let renderedHeight: number;
    let offsetX = 0;
    let offsetY = 0;

    if (imageAspectRatio > containerAspectRatio) {
      renderedWidth = containerWidth;
      renderedHeight = renderedWidth / imageAspectRatio;
      offsetY = (containerHeight - renderedHeight) / 2;
    } else {
      renderedHeight = containerHeight;
      renderedWidth = renderedHeight * imageAspectRatio;
      offsetX = (containerWidth - renderedWidth) / 2;
    }

    return { offsetX, offsetY, renderedWidth, renderedHeight, naturalWidth, naturalHeight };
  }, []);

  useEffect(() => {
    const container = mainMapContainerRef.current;
    if (!container || !naturalImageDimensions) return;

    const observerCallback = () => {
        const metrics = calculateMetrics(container, naturalImageDimensions);
        if (metrics) setMainMapRenderMetrics(metrics);
    }
    
    const resizeObserver = new ResizeObserver(observerCallback);
    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, [naturalImageDimensions, calculateMetrics]);

  useEffect(() => {
    if (!isMapModalOpen) return;
    const container = modalMapContainerRef.current;
    if (!container || !naturalImageDimensions) return;

    const observerCallback = () => {
        const metrics = calculateMetrics(container, naturalImageDimensions);
        if (metrics) setModalImageRenderMetrics(metrics);
    }
    
    const resizeObserver = new ResizeObserver(observerCallback);
    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, [naturalImageDimensions, calculateMetrics, isMapModalOpen]);

  const clampPosition = useCallback((pos: {x: number; y: number; scale: number}) => {
    if (!modalMapContainerRef.current || !modalImageRenderMetrics) return pos;

    const containerRect = modalMapContainerRef.current.getBoundingClientRect();
    const { renderedWidth, renderedHeight } = modalImageRenderMetrics;
    const { scale } = pos;
    
    const scaledWidth = renderedWidth * scale;
    const scaledHeight = renderedHeight * scale;

    const overflowX = Math.max(0, (scaledWidth - containerRect.width) / 2);
    const overflowY = Math.max(0, (scaledHeight - containerRect.height) / 2);

    const clampedX = Math.max(-overflowX, Math.min(pos.x, overflowX));
    const clampedY = Math.max(-overflowY, Math.min(pos.y, overflowY));
    
    return {
        scale: pos.scale,
        x: scaledWidth < containerRect.width ? 0 : clampedX,
        y: scaledHeight < containerRect.height ? 0 : clampedY,
    };
  }, [modalImageRenderMetrics]);

  const handleZoom = (direction: 'in' | 'out') => {
    if (!modalImageRenderMetrics || !modalMapContainerRef.current) return;
    
    setTransform(prev => {
        const newScale = Math.max(1, Math.min(direction === 'in' ? prev.scale * 1.2 : prev.scale / 1.2, 5));
        const center = { x: 0, y: 0 };
        const newX = center.x - (center.x - prev.x) * (newScale / prev.scale);
        const newY = center.y - (center.y - prev.y) * (newScale / prev.scale);
        
        return clampPosition({ scale: newScale, x: newX, y: newY });
    });
  };
  
  const handlePanStart = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !modalImageRenderMetrics) return;

    let target = e.target as HTMLElement;
    while (target && target !== e.currentTarget) {
      if (target.dataset.pin) {
        return;
      }
      target = target.parentElement as HTMLElement;
    }

    document.body.classList.add('dragging-map');

    panState.current = { x: e.clientX, y: e.clientY, startX: transform.x, startY: transform.y };
    setIsPanning(true);
    
    const handlePanMove = (moveEvent: globalThis.MouseEvent) => {
      moveEvent.preventDefault();
      const localPanStart = panState.current;
      if (!localPanStart) {
        return;
      }
      
      const dx = moveEvent.clientX - localPanStart.x;
      const dy = moveEvent.clientY - localPanStart.y;

      setTransform(prev => {
          const newX = localPanStart.startX + dx;
          const newY = localPanStart.startY + dy;
          return clampPosition({ scale: prev.scale, x: newX, y: newY });
      });
    };

    const handlePanEnd = () => {
      panState.current = null;
      setIsPanning(false);
      document.body.classList.remove('dragging-map');
      window.removeEventListener('mousemove', handlePanMove);
      window.removeEventListener('mouseup', handlePanEnd);
    };

    window.addEventListener('mousemove', handlePanMove);
    window.addEventListener('mouseup', handlePanEnd);
  }, [transform, modalImageRenderMetrics, clampPosition]);

  const handleTouchInteraction = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (!modalImageRenderMetrics || !modalMapContainerRef.current) return;

    e.preventDefault();

    const currentTouches = e.touches;
    const state: { pan?: any; pinch?: any } = {};

    if (currentTouches.length === 1) {
      const touch = currentTouches[0];
      panState.current = { x: touch.clientX, y: touch.clientY, startX: transform.x, startY: transform.y };
      setIsPanning(true);
      delete state.pinch;
    } else if (currentTouches.length === 2) {
      const t1 = currentTouches[0];
      const t2 = currentTouches[1];
      const distance = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      const center = { x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 };
      state.pinch = { distance, scale: transform.scale, center };
      panState.current = null;
      setIsPanning(false);
    }
    touchState.current = state;

    const handleTouchMove = (moveEvent: TouchEvent) => {
      if (!touchState.current && !panState.current) return;

      moveEvent.preventDefault();

      if (moveEvent.touches.length === 1 && panState.current) {
        const touch = moveEvent.touches[0];
        const dx = touch.clientX - panState.current.x;
        const dy = touch.clientY - panState.current.y;
        
        setTransform(prev => {
            if (!panState.current) return prev;
            const newX = panState.current.startX + dx;
            const newY = panState.current.startY + dy;
            return clampPosition({ ...prev, x: newX, y: newY });
        });

      } else if (moveEvent.touches.length === 2 && touchState.current?.pinch) {
        const t1 = moveEvent.touches[0];
        const t2 = moveEvent.touches[1];
        const newDistance = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
        const scaleRatio = newDistance / touchState.current.pinch.distance;
        let newScale = touchState.current.pinch.scale * scaleRatio;
        newScale = Math.max(1, Math.min(newScale, 5));

        const containerRect = modalMapContainerRef.current!.getBoundingClientRect();
        const pinchCenterOnScreen = touchState.current.pinch.center;
        
        const pinchCenterInContainer = {
            x: pinchCenterOnScreen.x - containerRect.left,
            y: pinchCenterOnScreen.y - containerRect.top
        };

        setTransform(prev => {
            const newX = pinchCenterInContainer.x - (pinchCenterInContainer.x - prev.x) * (newScale / prev.scale);
            const newY = pinchCenterInContainer.y - (pinchCenterInContainer.y - prev.y) * (newScale / prev.scale);

            return clampPosition({ scale: newScale, x: newX, y: newY });
        });
      }
    };

    const handleTouchEnd = () => {
      touchState.current = null;
      panState.current = null;
      setIsPanning(false);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };

    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('touchcancel', handleTouchEnd);

  }, [transform, modalImageRenderMetrics, clampPosition]);
  
  const renderLudicPins = (isModal: boolean) => {
    if (!isClient || isLoading) return null;

    const activeKey = isModal ? modalActivePopoverKey : activePopoverKey;
    const setActiveKey = isModal ? setModalActivePopoverKey : setActivePopoverKey;

    const totalPoints = mapView === 'ludico' ? clusters.length : geoClusters.length;
    if (totalPoints === 0) return null;

    return clusters.map((cluster, index) => {
      const clusterKey = `occurrence-cluster-${index}`;
      const clusterYear = cluster.occurrences[0]?.occurrenceDate.getFullYear();
      const pinColorClass = clusterYear ? getYearColor(clusterYear, availableYears) : 'fill-gray-500';
      
      return (
        <div
          key={clusterKey}
          data-pin="true"
          className="absolute"
          style={{
            left: `${cluster.x}%`,
            top: `${cluster.y}%`,
            transform: 'translate(-50%, -100%)',
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <Popover open={activeKey === clusterKey} onOpenChange={(open) => setActiveKey(open ? clusterKey : null)}>
              <PopoverTrigger asChild>
                  <div className="cursor-pointer">
                    <MapPin className={cn("h-5 w-5 stroke-white stroke-2 drop-shadow-lg", pinColorClass)} />
                    {cluster.occurrences.length > 1 && (
                        <Badge variant="destructive" className="absolute -right-2 -top-2 h-5 w-5 justify-center rounded-full p-0">
                            {cluster.occurrences.length}
                        </Badge>
                    )}
                  </div>
              </PopoverTrigger>
              <PopoverContent className="w-80 z-[60]" onOpenAutoFocus={(e) => e.preventDefault()}>
                  <div className="grid gap-4">
                    <div className="space-y-2">
                        <h4 className="font-medium leading-none">{cluster.occurrences.length > 1 ? 'Ocorrências Agrupadas' : 'Detalhes da Ocorrência'}</h4>
                        <p className="text-sm text-muted-foreground">
                            {cluster.occurrences.length} ocorrência(s) neste local.
                        </p>
                    </div>
                    <ScrollArea className="h-48">
                    <div className="grid gap-2 pr-4">
                        {cluster.occurrences.map(occ => (
                            <div key={occ.id} className="text-sm p-2 border rounded-md flex justify-between items-center">
                              <div>
                                <p><strong className="font-medium">Data:</strong> {format(occ.occurrenceDate, 'dd/MM/yyyy', { locale: ptBR })}</p>
                                <p><strong className="font-medium">Tipo:</strong> {occ.occurrenceType}</p>
                                <p><strong className="font-medium">Local:</strong> {occ.occurrenceLocation}</p>
                                {occ.location?.geo && (
                                  <p className="text-xs text-muted-foreground">
                                    Lat: {occ.location.geo.lat.toFixed(6)}, Lng: {occ.location.geo.lng.toFixed(6)}
                                  </p>
                                )}
                              </div>
                              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => {
                                    setActiveKey(null);
                                    setDetailedOccurrence(occ);
                                    setIsDetailModalOpen(true);
                                }}>
                                    <Eye className="h-4 w-4" />
                              </Button>
                            </div>
                        ))}
                    </div>
                    </ScrollArea>
                  </div>
              </PopoverContent>
          </Popover>
        </div>
      )
    });
  };

  const renderGeoPins = () => {
    if (!isClient || isLoading || geoClusters.length === 0) return null;

    return geoClusters.map((cluster, index) => {
      const clusterKey = `geo-occurrence-cluster-${index}`;
      const clusterYear = cluster.occurrences[0]?.occurrenceDate.getFullYear();
      const pinColor = clusterYear ? getYearColor(clusterYear, availableYears).replace('fill-', '') : 'gray-500';

      return (
        <AdvancedMarker
          key={clusterKey}
          position={{ lat: cluster.lat, lng: cluster.lng }}
          onClick={() => setActiveGeoPopoverKey(clusterKey)}
        >
          <Popover open={activeGeoPopoverKey === clusterKey} onOpenChange={(open) => setActiveGeoPopoverKey(open ? clusterKey : null)}>
            <PopoverTrigger asChild>
              <div className="cursor-pointer relative">
                <MapPin className={cn("h-6 w-6 stroke-white stroke-2 drop-shadow-lg", `fill-${pinColor}`)} />
                {cluster.occurrences.length > 1 && (
                  <Badge variant="destructive" className="absolute -right-2 -top-2 h-5 w-5 justify-center rounded-full p-0">
                    {cluster.occurrences.length}
                  </Badge>
                )}
              </div>
            </PopoverTrigger>
            <PopoverContent className="w-80 z-[60]" onOpenAutoFocus={(e) => e.preventDefault()}>
              <div className="grid gap-4">
                <div className="space-y-2">
                  <h4 className="font-medium leading-none">{cluster.occurrences.length > 1 ? 'Ocorrências Agrupadas' : 'Detalhes da Ocorrência'}</h4>
                  <p className="text-sm text-muted-foreground">
                    {cluster.occurrences.length} ocorrência(s) neste local.
                  </p>
                </div>
                <ScrollArea className="h-48">
                  <div className="grid gap-2 pr-4">
                    {cluster.occurrences.map(occ => (
                      <div key={occ.id} className="text-sm p-2 border rounded-md flex justify-between items-center">
                        <div>
                          <p><strong className="font-medium">Data:</strong> {format(occ.occurrenceDate, 'dd/MM/yyyy', { locale: ptBR })}</p>
                          <p><strong className="font-medium">Tipo:</strong> {occ.occurrenceType}</p>
                          <p><strong className="font-medium">Local:</strong> {occ.occurrenceLocation}</p>
                          {occ.location?.geo && (
                            <p className="text-xs text-muted-foreground">
                              Lat: {occ.location.geo.lat.toFixed(6)}, Lng: {occ.location.geo.lng.toFixed(6)}
                            </p>
                          )}
                        </div>
                        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => {
                          setActiveGeoPopoverKey(null);
                          setDetailedOccurrence(occ);
                          setIsDetailModalOpen(true);
                        }}>
                          <Eye className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </div>
            </PopoverContent>
          </Popover>
        </AdvancedMarker>
      );
    });
  };

  const GOOGLE_MAPS_API_KEY = "AIzaSyAHSWMrKodwOLXO7VGTq35r6vFgOJ-AH9I";

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Mapa de Ocorrências</CardTitle>
          <CardDescription>
            Filtre e visualize a localização das ocorrências (acidentes/incidentes) no mapa.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            <div className="space-y-2">
                <Label>Filtrar por Ano</Label>
                <SheetFilter
                    title='Filtrar Anos'
                    options={availableYears.map(y => ({ value: y, label: y }))}
                    selected={filterYear}
                    onChange={setFilterYear}
                    disabled={isLoading || availableYears.length === 0}
                    buttonText='Filtrar por Ano'
                    filterKey='years'
                    menuId="acidentes"
                    subMenuId="map-report"
                />
            </div>
            <div className="space-y-2">
                <Label>Filtrar por Tipo</Label>
                <SheetFilter
                    title='Filtrar Tipos'
                    options={occurrenceTypes.map(t => ({ value: t, label: t }))}
                    selected={filterType}
                    onChange={setFilterType}
                    disabled={!occurrenceTypes || occurrenceTypes.length === 0}
                    buttonText='Filtrar por Tipo'
                    filterKey='types'
                    menuId="acidentes"
                    subMenuId="map-report"
                />
            </div>
            <div className="space-y-2">
                <Label>Filtrar por Local</Label>
                <SheetFilter
                    title='Filtrar Locais'
                    options={locations.map(l => ({ value: l, label: l }))}
                    selected={filterLocation}
                    onChange={setFilterLocation}
                    disabled={!locations || locations.length === 0}
                    buttonText='Filtrar por Local'
                    filterKey='locations'
                    menuId="acidentes"
                    subMenuId="map-report"
                />
            </div>
            <div className="space-y-2">
                <Label>Filtrar por Mês(es)</Label>
                <SheetFilter
                    title='Filtrar por Mês'
                    options={monthOptions}
                    selected={filterMonths}
                    onChange={setFilterMonths}
                    buttonText='Filtrar por Mês'
                    filterKey='months'
                    menuId="acidentes"
                    subMenuId="map-report"
                />
            </div>
            <div className="space-y-2">
                <Label>Filtrar por Análise</Label>
                <SheetFilter
                    title='Filtrar Análises'
                    options={Object.entries(analysisMapping).map(([key, {label}]) => ({ value: key, label }))}
                    selected={filterAnalysis}
                    onChange={setFilterAnalysis}
                    buttonText='Filtrar por Análise'
                    filterKey='analysis'
                    menuId="acidentes"
                    subMenuId="map-report"
                />
            </div>
            <div className="space-y-2">
                <Label>Filtrar Faixa Etária</Label>
                <SheetFilter
                    title='Filtrar Faixa Etária'
                    options={ageGroupOptions}
                    selected={filterAgeGroup}
                    onChange={setFilterAgeGroup}
                    buttonText='Filtrar Faixa Etária'
                    filterKey='ageGroups'
                    menuId="acidentes"
                    subMenuId="map-report"
                />
            </div>
            <div className="space-y-2">
                <Label>Filtrar por Vítima</Label>
                <Select value={filterVictim} onValueChange={setFilterVictim}>
                    <SelectTrigger>
                        <SelectValue placeholder="Todas" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Todas</SelectItem>
                        <SelectItem value="with">Com pessoa envolvida</SelectItem>
                        <SelectItem value="without">Sem vítima</SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <div className="space-y-2">
                <Label>Filtrar por Ambulância</Label>
                <Select value={filterAmbulance} onValueChange={setFilterAmbulance}>
                    <SelectTrigger>
                        <SelectValue placeholder="Todas" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Todas</SelectItem>
                        <SelectItem value="with">Com ambulância</SelectItem>
                        <SelectItem value="without">Sem ambulância</SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <div className="space-y-2">
                <Label>Filtrar por Nome</Label>
                <Input
                    placeholder="Nome do envolvido"
                    value={filterName}
                    onChange={(e) => setFilterName(e.target.value)}
                    disabled={filterVictim === 'without'}
                />
            </div>
            
            <Button onClick={clearFilters} variant="outline" className="w-full">
              Limpar Filtros
            </Button>
          </div>
        </CardContent>
      </Card>
      
      <Dialog onOpenChange={(isOpen) => {
        setIsMapModalOpen(isOpen);
        if (isOpen) {
          setTransform({ scale: 1, x: 0, y: 0 });
        }
      }} open={isMapModalOpen}>
        <Card>
            <CardHeader>
              <div className='flex justify-between items-center gap-4'>
                <div>
                  <CardTitle>Visualização no Mapa</CardTitle>
                  <CardDescription>
                    {isLoading ? 'Carregando...' : `Foram encontradas ${filteredOccurrences.length} ocorrências com marcação para o mapa selecionado.`}
                  </CardDescription>
                </div>
                {mapView === 'ludico' && (
                  <DialogTrigger asChild>
                      <Button variant="outline" disabled={isLoadingMap || !mapUrl || clusters.length === 0}>
                          <ZoomIn className="mr-2 h-4 w-4" /> Ampliar Mapa
                      </Button>
                  </DialogTrigger>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <Tabs value={mapView} onValueChange={(v) => setMapView(v as 'ludico' | 'geo')} className="w-full">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="ludico">Mapa Lúdico</TabsTrigger>
                  <TabsTrigger value="geo">Mapa Georreferenciado</TabsTrigger>
                </TabsList>
                <TabsContent value="ludico">
                  <div ref={mainMapContainerRef} className="relative mt-4 w-full aspect-video border-2 border-dashed rounded-md bg-muted/20 flex items-center justify-center overflow-hidden">
                    {isLoadingMap || isLoading ? ( <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                    ) : mapUrl ? (
                      <>
                          <NextImage 
                            src={mapUrl} 
                            alt="Mapa de ocorrências" 
                            fill 
                            className="object-contain"
                            onLoad={handleImageLoad}
                            onDragStart={(e) => e.preventDefault()}
                          />
                          {mainMapRenderMetrics && (
                            <div className="absolute" style={{
                              width: `${mainMapRenderMetrics.renderedWidth}px`,
                              height: `${mainMapRenderMetrics.renderedHeight}px`,
                              top: `${mainMapRenderMetrics.offsetY}px`,
                              left: `${mainMapRenderMetrics.offsetX}px`,
                            }}>
                              <div className="relative w-full h-full">
                                {renderLudicPins(false)}
                              </div>
                            </div>
                          )}
                      </>
                    ) : (
                      <p className="text-muted-foreground text-center p-4">
                        Nenhum mapa foi carregado. <br />Vá para "Configurações" &gt; "Gerenciar Mapa" para fazer o upload.
                      </p>
                    )}
                  </div>
                </TabsContent>
                <TabsContent value="geo">
                  <div className="relative mt-4 w-full aspect-video border-2 border-dashed rounded-md bg-muted/20 flex items-center justify-center overflow-hidden">
                    {GOOGLE_MAPS_API_KEY ? (
                      <APIProvider apiKey={GOOGLE_MAPS_API_KEY} libraries={['marker']}>
                        <MapBoundsUpdater points={geoPointsForBounds} isMobile={isMobile} />
                        <GoogleMap defaultCenter={mapCenter || { lat: -25.0945, lng: -50.1633 }} defaultZoom={15} mapId={'b3b3c3e8f9b9a9e'} mapTypeId={'satellite'} gestureHandling="greedy">
                          {renderGeoPins()}
                        </GoogleMap>
                      </APIProvider>
                    ) : (
                      <p className="text-destructive text-center p-4">Chave de API do Google Maps não configurada.</p>
                    )}
                  </div>
                <p className="text-xs text-muted-foreground text-center p-2 border rounded-md mt-4 bg-muted/50">
                  <strong>Dica do Street View:</strong> Para uma visão em 360°, clique e arraste o "bonequinho" (Pegman) localizado no canto inferior do mapa para o ponto desejado. As imagens do Street View são fornecidas diretamente pelo Google Maps; por isso, esteja ciente de que, em alguns locais, os registros visuais podem estar desatualizados em relação ao cenário atual.
                </p>
                </TabsContent>
              </Tabs>
            </CardContent>
        </Card>
        <DialogContent showClose={false} className="max-w-7xl h-[90vh] flex flex-col p-0">
            <DialogHeader className="p-4 border-b">
                <DialogTitle>Mapa Interativo de Ocorrências</DialogTitle>
                <DialogDescription>Clique e arraste para mover. Dê um clique em um pino para ver os detalhes.</DialogDescription>
            </DialogHeader>
            <div
                ref={modalMapContainerRef}
                className={cn("flex-1 relative overflow-hidden bg-muted/80 flex justify-center items-center w-full h-full", isPanning ? 'dragging-map' : 'cursor-grab')}
                onTouchStart={handleTouchInteraction}
                onMouseDown={handlePanStart}
            >
                {mapUrl ? (
                    <div
                        style={{
                            width: '100%',
                            height: '100%',
                            transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
                        }}
                        onDragStart={(e) => e.preventDefault()}
                    >
                        <div className="relative w-full h-full">
                             <NextImage
                                src={mapUrl}
                                alt="Mapa ampliado"
                                fill
                                className="object-contain"
                                onLoad={handleImageLoad}
                            />
                            {modalImageRenderMetrics && (
                            <div
                                className="absolute"
                                style={{
                                    width: `${modalImageRenderMetrics.renderedWidth}px`,
                                    height: `${modalImageRenderMetrics.renderedHeight}px`,
                                    top: `${modalImageRenderMetrics.offsetY}px`,
                                    left: `${modalImageRenderMetrics.offsetX}px`,
                                }}
                            >
                                <div className="relative w-full h-full">
                                    {renderLudicPins(true)}
                                </div>
                            </div>
                            )}
                        </div>
                    </div>
                ) : isLoadingMap ? (
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                ) : (
                <p className="text-center p-4">Mapa não disponível.</p>
                )}
            </div>
            <div className="absolute top-4 right-4 flex flex-col items-center gap-2">
                <DialogClose asChild>
                    <Button variant="outline">Fechar modo ampliado</Button>
                </DialogClose>
                {isMobile ? null : (
                  <div className="mt-2 flex flex-col gap-2">
                      <Button variant="outline" size="icon" onClick={() => handleZoom('in')} disabled={!modalImageRenderMetrics || transform.scale >= 5}><ZoomIn/></Button>
                      <Button variant="outline" size="icon" onClick={() => handleZoom('out')} disabled={!modalImageRenderMetrics || transform.scale <= 1}><ZoomOut/></Button>
                  </div>
                )}
            </div>
        </DialogContent>
      </Dialog>
      
      <Dialog open={isDetailModalOpen} onOpenChange={(isOpen) => {
        if (!isOpen) {
          setDetailedOccurrence(null);
        }
        setIsDetailModalOpen(isOpen);
      }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Detalhes da Ocorrência</DialogTitle>
            <DialogDescription>Visualização detalhada da ocorrência selecionada.</DialogDescription>
          </DialogHeader>
          {detailedOccurrence && (
            <>
              <ScrollArea className="max-h-[70vh] pr-6">
                <div className="space-y-4 py-4">
                  
                  <div className="space-y-2">
                    <h4 className="font-semibold text-foreground">Dados da Ocorrência</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-md border p-4">
                      <div>
                        <Label className="text-muted-foreground">Data</Label>
                        <p>{format(detailedOccurrence.occurrenceDate, 'dd/MM/yyyy', { locale: ptBR })}</p>
                      </div>
                      <div>
                        <Label className="text-muted-foreground">Local</Label>
                        <p>{detailedOccurrence.occurrenceLocation}</p>
                      </div>
                      <div>
                        <Label className="text-muted-foreground">Tipo de Ocorrência</Label>
                        <p>{detailedOccurrence.occurrenceType}</p>
                      </div>
                      <div>
                        <Label className="text-muted-foreground">Análise</Label>
                        <div>
                          {analysisMapping[detailedOccurrence.analysis] ? (
                              <Badge className={cn(analysisMapping[detailedOccurrence.analysis].className)}>
                                  {analysisMapping[detailedOccurrence.analysis].label}
                              </Badge>
                          ) : 'N/A'}
                        </div>
                      </div>
                      <div className="col-span-1 md:col-span-2">
                        <Label className="text-muted-foreground">Descrição</Label>
                        <p className="whitespace-pre-wrap">{detailedOccurrence.description}</p>
                      </div>                      
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-semibold text-foreground">Dados do Envolvido</h4>
                    {detailedOccurrence.hasVictim === false ? (
                      <div className="rounded-md border p-4">
                        <p className="text-sm text-muted-foreground">
                          Esta ocorrência foi registrada como <span className="font-semibold text-foreground">sem vítima</span> — não há dados de pessoa envolvida.
                        </p>
                      </div>
                    ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-md border p-4">
                        <div>
                          <Label className="text-muted-foreground">Nome Completo</Label>
                          <p>{detailedOccurrence.involvedPersonName}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">CPF</Label>
                          <p>{detailedOccurrence.cpf || 'Não informado'}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">Data de Nascimento</Label>
                          <p>{detailedOccurrence.birthDate || 'Não informado'}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">Faixa Etária</Label>
                          <p>{ageGroupOptions.find(o => o.value === detailedOccurrence.ageGroup)?.label || detailedOccurrence.ageGroup || 'Não informado'}</p>
                        </div>
                         <div>
                          <Label className="text-muted-foreground">Telefone</Label>
                          <p>{detailedOccurrence.phone || 'Não informado'}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">Cidade/Estado</Label>
                          <p>{detailedOccurrence.city || 'Não informado'} / {detailedOccurrence.state || 'N/A'}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">Ambulância</Label>
                          <p>
                            {detailedOccurrence.ambulanceUsed === true
                              ? 'Com ambulância'
                              : detailedOccurrence.ambulanceUsed === false
                                ? 'Sem ambulância'
                                : 'Não informado'}
                          </p>
                        </div>
                    </div>
                    )}
                  </div>

                </div>
              </ScrollArea>
              <div className="flex justify-end pt-2">
                  <DialogClose asChild>
                      <Button type="button" variant="secondary">
                          Fechar
                      </Button>
                  </DialogClose>
              </div>
            </>
           )}
        </DialogContent>
      </Dialog>
    </div>
  );
}