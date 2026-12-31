
'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useFirestore, useUser } from '@/firebase';
import { collection, getDoc, doc, Timestamp, deleteDoc, onSnapshot } from 'firebase/firestore';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Skeleton } from './ui/skeleton';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Pencil, Trash2, Loader2, Eye, FileDown } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
  DialogDescription,
} from "@/components/ui/dialog";
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { Label } from './ui/label';
import { ScrollArea } from './ui/scroll-area';
import { SheetFilter } from './sheet-filter';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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

interface OccurrenceReportProps {
  onEdit: (occurrence: Occurrence, scrollPosition: number) => void;
  initialScrollPosition?: number;
}


const analysisMapping: Record<string, { label: string, className: string }> = {
    alta: { label: 'Alta', className: 'bg-red-500 text-white hover:bg-red-600' },
    media: { label: 'Média', className: 'bg-orange-500 text-white hover:bg-orange-600' },
    baixa: { label: 'Baixa', className: 'bg-yellow-500 text-black hover:bg-yellow-600' }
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

export function OccurrenceReport({ onEdit, initialScrollPosition }: OccurrenceReportProps) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const { profile } = useProfile();

  
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [selectedOccurrence, setSelectedOccurrence] = useState<Occurrence | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);
  const [isClient, setIsClient] = useState(false);
  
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
  
  // Dynamic options for selects
  const [availableYears, setAvailableYears] = useState<string[]>([]);
  const [occurrenceTypes, setOccurrenceTypes] = useState<string[]>([]);
  const [locations, setLocations] = useState<string[]>([]);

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
  
  // Fetch all occurrences with real-time updates
  useEffect(() => {
    if (!user || !firestore) return;
    let unsubscribe = () => {};
    const subscribe = async () => {
      setIsLoading(true);
      const access = await getReportAccess(firestore, user.uid, profile, 'acidentes', 'occurrence-report');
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

          return {
            id: doc.id,
            ...data,
            occurrenceDate: occurrenceDate,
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

      setOccurrences(occurrencesData.sort((a, b) => b.occurrenceDate.getTime() - a.occurrenceDate.getTime()));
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

  // Efeito para garantir que o scroll comece no topo (último lançamento) ao carregar
  useEffect(() => {
    if (!isLoading) {
      const timer = setTimeout(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0; 
        }
        const element = document.getElementById('report-top');
        if (element) {
          element.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [isLoading]);

  // Efeito para garantir que o scroll volte ao topo ao fechar o modal
  useEffect(() => {
    if (!selectedOccurrence && !isLoading) {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
      const element = document.getElementById('report-top');
      if (element) {
        element.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    }
  }, [selectedOccurrence, isLoading]);

  const filteredOccurrences = useMemo(() => {
    if (profile && profile !== 'admin' && ![filterYear, filterMonths, filterType, filterLocation, filterAnalysis, filterAgeGroup].some(filter => filter.length > 0) && !filterName && filterVictim === 'all' && filterAmbulance === 'all') return [];
    return occurrences.filter(occ => {
      const occDate = occ.occurrenceDate;
      if (!occDate || !isClient) return false;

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

      return yearMatch && monthMatch && typeMatch && locationMatch && analysisMatch && nameMatch && ageGroupMatch && victimMatch && ambulanceMatch;
    });
  }, [occurrences, filterYear, filterMonths, filterType, filterLocation, filterName, filterVictim, filterAmbulance, filterAnalysis, filterAgeGroup, isClient, profile]);

  const clearFilters = () => {
    setFilterYear([]);
    setFilterMonths([]);
    setFilterType([]);
    setFilterLocation([]);
    setFilterName('');
    setFilterVictim('all');
    setFilterAmbulance('all');
    setFilterAnalysis([]);
    setFilterAgeGroup([]);
  }

  const handleExportToWord = () => {
    if (filteredOccurrences.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Nenhum dado para exportar',
        description: 'A lista filtrada está vazia.',
      });
      return;
    }

    const escapeHtml = (value: string) => value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    const groupedByType = new Map<string, Occurrence[]>();
    filteredOccurrences.forEach(occurrence => {
      const type = occurrence.occurrenceType || 'Sem Tipo';
      const group = groupedByType.get(type) || [];
      group.push(occurrence);
      groupedByType.set(type, group);
    });

    const groupsHtml = Array.from(groupedByType.entries()).map(([type, groupOccurrences]) => {
      const rowsHtml = groupOccurrences.map((occurrence, index) => {
        const occurrenceDate = occurrence.occurrenceDate;
        const year = occurrenceDate ? format(occurrenceDate, 'yyyy') : 'Não informado';
        const month = occurrenceDate
          ? monthOptions[occurrenceDate.getMonth()]?.label || 'Não informado'
          : 'Não informado';
        const ambulance = occurrence.hasVictim === false
          ? 'Não se aplica'
          : occurrence.ambulanceUsed === true
            ? 'Com ambulância'
            : occurrence.ambulanceUsed === false
              ? 'Sem ambulância'
              : 'Não informado';
        const ageGroup = occurrence.hasVictim === false
          ? 'Não se aplica'
          : ageGroupOptions.find(option => option.value === occurrence.ageGroup)?.label
            || occurrence.ageGroup
            || 'Não informado';
        const backgroundColor = index % 2 === 0 ? '#FFFFFF' : '#F3F6F4';
        const cellStyle = `background-color: ${backgroundColor}; border: 1px solid #D0D7DE; padding: 7px 8px; vertical-align: middle;`;

        return `
          <tr>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(occurrence.occurrenceType || 'Sem Tipo')}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(occurrence.occurrenceLocation || 'Não informado')}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(year)}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(month)}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(ambulance)}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(ageGroup)}</td>
          </tr>
        `;
      }).join('');

      const occurrenceNoun = groupOccurrences.length === 1 ? 'ocorrência' : 'ocorrências';
      const headerStyle = 'background-color: #1B4332; color: #FFFFFF; font-weight: bold; text-align: left; padding: 8px; border: 1px solid #D0D7DE; vertical-align: middle;';

      return `
        <table border="1" bordercolor="#D0D7DE" cellpadding="0" cellspacing="0" width="100%" style="margin: 0 0 18px 0; border-collapse: collapse; table-layout: fixed; font-family: Arial, sans-serif; font-size: 11px; page-break-inside: avoid;">
          <thead>
            <tr>
              <td colspan="6" style="border: 0; padding: 0 0 3px 0; color: #1B4332; font-family: Arial, sans-serif; font-size: 17px; font-weight: bold; line-height: 18px; mso-margin-top-alt: 0; mso-margin-bottom-alt: 0;">${escapeHtml(type)} (${groupOccurrences.length} ${occurrenceNoun})</td>
            </tr>
            <tr>
              <th width="17%" bgcolor="#1B4332" style="width: 17%; ${headerStyle}">Tipo</th>
              <th width="18%" bgcolor="#1B4332" style="width: 18%; ${headerStyle}">Local</th>
              <th width="11%" bgcolor="#1B4332" style="width: 11%; ${headerStyle}">Ano</th>
              <th width="15%" bgcolor="#1B4332" style="width: 15%; ${headerStyle}">Mês</th>
              <th width="20%" bgcolor="#1B4332" style="width: 20%; ${headerStyle}">Ambulância</th>
              <th width="19%" bgcolor="#1B4332" style="width: 19%; ${headerStyle}">Faixa Etária</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    }).join('');

    const exportedAt = format(new Date(), 'dd/MM/yyyy, HH:mm:ss', { locale: ptBR });
    const occurrenceNoun = filteredOccurrences.length === 1 ? 'ocorrência' : 'ocorrências';
    const html = `
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="UTF-8">
        <title>Relatório de Ocorrências</title>
      </head>
      <body style="margin: 12mm; color: #1F2933; font-family: Arial, sans-serif;">
        <div style="margin: 0 0 18px; color: #1B4332; font-family: Arial, sans-serif; font-size: 14px; font-weight: bold;">ALMA Guardia</div>
        <h1 style="margin: 0 0 6px; color: #1B4332; font-family: Arial, sans-serif; font-size: 24px; font-weight: bold;">Relatório de Ocorrências</h1>
        <p style="margin: 0 0 18px; color: #52615A; font-family: Arial, sans-serif; font-size: 12px;">Exportado em: ${escapeHtml(exportedAt)}</p>
        <table border="0" cellpadding="12" cellspacing="0" width="100%" bgcolor="#E8F0EC" style="margin: 0 0 24px; border-left: 4px solid #1B4332; background-color: #E8F0EC;">
          <tbody>
            <tr>
              <td bgcolor="#E8F0EC" style="border-left: 4px solid #1B4332; background-color: #E8F0EC; color: #1B4332; font-family: Arial, sans-serif; font-size: 14px; font-weight: bold;">Total de ocorrências na lista: ${filteredOccurrences.length} ${occurrenceNoun}</td>
            </tr>
          </tbody>
        </table>
        ${groupsHtml}
      </body>
      </html>
    `;

    const blob = new Blob([html], { type: 'application/msword' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'relatorio_ocorrencias.doc';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDelete = async (occurrenceId: string) => {
    if (!firestore || !user) {
      toast({ variant: 'destructive', title: 'Erro', description: 'Usuário não autenticado.'});
      return;
    }
    setIsDeleting(occurrenceId);
    try {
      const docRef = doc(firestore, 'sgs_genius', user.uid, 'chat_messages', occurrenceId);
      await deleteDoc(docRef);
      
      toast({
        title: 'Sucesso!',
        description: 'Ocorrência excluída com sucesso.',
      });
    } catch (error) {
      console.error("Error deleting occurrence:", error);
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir',
        description: 'Não foi possível excluir a ocorrência.',
      });
    } finally {
      setIsDeleting(null);
    }
  };

  // Quando abrir o modal de visualização, apenas define a ocorrência selecionada
  const handleOpenViewDialog = (occurrence: Occurrence) => {
    setSelectedOccurrence(occurrence);
  };

  const handleEdit = (occurrence: Occurrence) => {
    onEdit(occurrence, 0); // Sempre volta para o topo ao retornar da edição
  };
  
  const renderSkeletons = () => (
    Array.from({ length: 5 }).map((_, i) => (
      <TableRow key={i}>
        <TableCell><Skeleton className="h-5 w-32" /></TableCell>
        <TableCell><Skeleton className="h-5 w-32" /></TableCell>
        <TableCell><Skeleton className="h-5 w-20" /></TableCell>
        <TableCell><Skeleton className="h-5 w-24" /></TableCell>
        <TableCell><Skeleton className="h-5 w-16" /></TableCell>
        <TableCell><Skeleton className="h-5 w-20" /></TableCell>
      </TableRow>
    ))
  );

  return (
    <div id="report-top" className="space-y-6 w-full max-w-full overflow-x-hidden">
      <Card>
        <CardHeader>
          <CardTitle>Relatório de Ocorrências</CardTitle>
          <CardDescription>
            Filtre e visualize as ocorrências registradas no sistema.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Filtrar por Mês(es)</Label>
            <SheetFilter
              title="Filtrar por Mês"
              options={monthOptions}
              selected={filterMonths}
              onChange={setFilterMonths}
              buttonText="Filtrar por Mês"
              filterKey="months"
              menuId="acidentes"
              subMenuId="occurrence-report"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 items-end">
            <div className='space-y-2'>
                <Label>Filtrar por Local</Label>
                <SheetFilter
                  title='Filtrar Locais'
                  options={locations.map(l => ({ value: l, label: l }))}
                  selected={filterLocation}
                  onChange={setFilterLocation}
                  disabled={locations.length === 0}
                  buttonText='Filtrar por Local'
                  filterKey="locations"
                  menuId="acidentes"
                  subMenuId="occurrence-report"
                />
            </div>
            <div className='space-y-2'>
                <Label>Filtrar por Ano</Label>
                <SheetFilter
                    title='Filtrar Anos'
                    options={availableYears.map(y => ({ value: y, label: y }))}
                    selected={filterYear}
                    onChange={setFilterYear}
                    disabled={isLoading || availableYears.length === 0}
                    buttonText='Filtrar por Ano'
                    filterKey="years"
                    menuId="acidentes"
                    subMenuId="occurrence-report"
                />
            </div>
            <div className='space-y-2'>
                <Label>Filtrar por Tipo</Label>
                 <SheetFilter
                    title='Filtrar Tipos'
                    options={occurrenceTypes.map(t => ({ value: t, label: t }))}
                    selected={filterType}
                    onChange={setFilterType}
                    disabled={!occurrenceTypes || occurrenceTypes.length === 0}
                    buttonText='Filtrar por Tipo'
                    filterKey="types"
                    menuId="acidentes"
                    subMenuId="occurrence-report"
                />
            </div>
            <div className='space-y-2'>
                <Label>Filtrar por Análise</Label>
                <SheetFilter
                    title='Filtrar Análises'
                    options={Object.entries(analysisMapping).map(([key, {label}]) => ({ value: key, label: label }))}
                    selected={filterAnalysis}
                    onChange={setFilterAnalysis}
                    buttonText='Filtrar por Análise'
                    filterKey="analysis"
                    menuId="acidentes"
                    subMenuId="occurrence-report"
                />
            </div>
            <div className='space-y-2'>
                <Label>Filtrar Faixa Etária</Label>
                 <SheetFilter
                    title='Filtrar Faixa Etária'
                    options={ageGroupOptions}
                    selected={filterAgeGroup}
                    onChange={setFilterAgeGroup}
                    buttonText='Filtrar Faixa Etária'
                    filterKey="ageGroups"
                    menuId="acidentes"
                    subMenuId="occurrence-report"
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

            <div className="space-y-2 lg:col-span-2">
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

      <Dialog onOpenChange={(isOpen) => !isOpen && setSelectedOccurrence(null)}>
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <CardTitle>Resultados</CardTitle>
                <CardDescription>
                  Foram encontradas {filteredOccurrences.length} ocorrências.
                </CardDescription>
              </div>
              <Button onClick={handleExportToWord} disabled={isLoading || filteredOccurrences.length === 0}>
                <FileDown className="mr-2 h-4 w-4" />
                Exportar
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0 md:p-6 md:pt-0">
            {/* Adicionado wrapper para scroll horizontal em telas pequenas */}
            {/* A largura mínima evita que as fontes diminuam no celular */}
            <div ref={scrollContainerRef} className="max-h-[65vh] overflow-y-auto md:max-h-none overflow-x-auto w-full border-t md:border-none">
              <Table>
                <TableHeader className="sticky top-0 bg-card z-10 shadow-sm">
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Local</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Envolvido</TableHead>
                    <TableHead>Ambulância</TableHead>
                    <TableHead>Análise</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    renderSkeletons()
                  ) : filteredOccurrences.length > 0 ? (
                    filteredOccurrences.map((occ) => (
                      <TableRow key={occ.id} className={cn(occ.analysis === 'alta' && 'bg-destructive/10 hover:bg-destructive/20')}>
                        <TableCell>{occ.occurrenceDate ? format(occ.occurrenceDate, 'dd/MM/yyyy', { locale: ptBR }) : 'N/A'}</TableCell>
                        <TableCell>{occ.occurrenceLocation}</TableCell>
                        <TableCell>{occ.occurrenceType}</TableCell>
                        <TableCell>{occ.hasVictim === false ? 'Sem vítima' : occ.involvedPersonName}</TableCell>
                        <TableCell>
                          {occ.hasVictim === false
                            ? 'Não se aplica'
                            : occ.ambulanceUsed === true
                              ? 'Com ambulância'
                              : occ.ambulanceUsed === false
                                ? 'Sem ambulância'
                                : 'Não informado'}
                        </TableCell>
                        <TableCell>
                          {occ.analysis && analysisMapping[occ.analysis] ? (
                              <Badge className={cn(analysisMapping[occ.analysis].className)}>
                                  {analysisMapping[occ.analysis].label}
                              </Badge>
                          ) : 'N/A'}
                        </TableCell>
                        <TableCell className="text-right">
                          <DialogTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-primary" aria-label="Visualizar ocorrência" onClick={() => handleOpenViewDialog(occ)}>
                                <Eye className="h-4 w-4" />
                            </Button>
                          </DialogTrigger>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-primary" aria-label="Editar ocorrência" onClick={() => handleEdit(occ)}>
                              <Pencil className="h-4 w-4" />
                          </Button>
                          <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                    aria-label="Excluir ocorrência"
                                    disabled={isDeleting === occ.id}
                                  >
                                    {isDeleting === occ.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                  <AlertDialogHeader>
                                      <AlertDialogTitle>Você tem certeza?</AlertDialogTitle>
                                      <AlertDialogDescription>
                                      Esta ação não pode ser desfeita. Isso excluirá permanentemente o registro da ocorrência {occ.hasVictim === false ? <span className="font-semibold">sem vítima</span> : <>de <span className="font-semibold">{occ.involvedPersonName}</span></>} do dia <span className="font-semibold">{occ.occurrenceDate ? format(occ.occurrenceDate, 'dd/MM/yyyy') : ''}</span>.
                                      </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                      <AlertDialogAction 
                                          onClick={() => handleDelete(occ.id)}
                                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                      >
                                          Sim, excluir
                                      </AlertDialogAction>
                                  </AlertDialogFooter>
                              </AlertDialogContent>
                          </AlertDialog>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 text-center">
                        {occurrences.length === 0 ? "Nenhuma ocorrência registrada ainda." : "Nenhuma ocorrência encontrada com os filtros selecionados."}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
        
        <DialogContent className="max-w-2xl" onCloseAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Detalhes da Ocorrência</DialogTitle>
            <DialogDescription>
              Visualização detalhada do registro de ocorrência.
            </DialogDescription>
          </DialogHeader>
          {selectedOccurrence && (
            <>
              <ScrollArea className="max-h-[70vh] pr-6">
                <div className="space-y-4 py-4">
                  
                  <div className="space-y-2">
                    <h4 className="font-semibold text-foreground">Dados da Ocorrência</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-md border p-4">
                      <div>
                        <Label className="text-muted-foreground">Data</Label>
                        <p>{format(selectedOccurrence.occurrenceDate, 'dd/MM/yyyy', { locale: ptBR })}</p>
                      </div>
                      <div>
                        <Label className="text-muted-foreground">Local</Label>
                        <p>{selectedOccurrence.occurrenceLocation}</p>
                      </div>
                      <div>
                        <Label className="text-muted-foreground">Tipo de Ocorrência</Label>
                        <p>{selectedOccurrence.occurrenceType}</p>
                      </div>
                      <div>
                        <Label className="text-muted-foreground">Análise</Label>
                        <div>
                          {analysisMapping[selectedOccurrence.analysis] ? (
                              <Badge className={cn(analysisMapping[selectedOccurrence.analysis].className)}>
                                  {analysisMapping[selectedOccurrence.analysis].label}
                              </Badge>
                          ) : 'N/A'}
                        </div>
                      </div>
                      <div className="col-span-1 md:col-span-2">
                        <Label className="text-muted-foreground">Descrição</Label>
                        <p className="whitespace-pre-wrap">{selectedOccurrence.description}</p>
                      </div>
                      {selectedOccurrence.location?.geo && (
                        <div className="mt-4 p-3 bg-muted rounded-md text-sm col-span-1 md:col-span-2">
                          <p><span className="font-semibold">Latitude:</span> {selectedOccurrence.location.geo.lat.toFixed(6)}</p>
                          <p><span className="font-semibold">Longitude:</span> {selectedOccurrence.location.geo.lng.toFixed(6)}</p>
                        </div>
                      )}
                      {selectedOccurrence.location?.ludico && (
                        <div className="mt-4 p-3 bg-muted rounded-md text-sm col-span-1 md:col-span-2">
                          <p className="font-semibold">Coordenadas no Mapa Lúdico</p>
                          <p>
                            <span className="font-semibold">X:</span> {selectedOccurrence.location.ludico.x.toFixed(2)}% | 
                            <span className="font-semibold ml-2">Y:</span> {selectedOccurrence.location.ludico.y.toFixed(2)}%
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-semibold text-foreground">Dados do Envolvido</h4>
                    {selectedOccurrence.hasVictim === false ? (
                      <div className="rounded-md border p-4">
                        <p className="text-sm text-muted-foreground">Esta ocorrência foi registrada como <span className="font-semibold text-foreground">sem vítima</span> — não há dados de pessoa envolvida.</p>
                      </div>
                    ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-md border p-4">
                        <div>
                          <Label className="text-muted-foreground">Nome Completo</Label>
                          <p>{selectedOccurrence.involvedPersonName}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">CPF</Label>
                          <p>{selectedOccurrence.cpf || 'Não informado'}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">Data de Nascimento</Label>
                          <p>{selectedOccurrence.birthDate || 'Não informado'}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">Faixa Etária</Label>
                          <p>{ageGroupOptions.find(o => o.value === selectedOccurrence.ageGroup)?.label || selectedOccurrence.ageGroup || 'Não informado'}</p>
                        </div>
                         <div>
                          <Label className="text-muted-foreground">Telefone</Label>
                          <p>{selectedOccurrence.phone || 'Não informado'}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">Cidade/Estado</Label>
                          <p>{selectedOccurrence.city || 'Não informado'} / {selectedOccurrence.state || 'N/A'}</p>
                        </div>
                        <div>
                          <Label className="text-muted-foreground">Ambulância</Label>
                          <p>
                            {selectedOccurrence.ambulanceUsed === true
                              ? 'Com ambulância'
                              : selectedOccurrence.ambulanceUsed === false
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

    