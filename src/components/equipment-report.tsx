'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { useFirestore, useUser } from '@/firebase';
import { useProfile } from '@/context/profile-context';
import { applyReportAccessQuery, filterByReportAccess, useReportAccess } from '@/utils/report-access';
import { collection, getDoc, doc, Timestamp, deleteDoc, onSnapshot, updateDoc } from 'firebase/firestore';
import { format, differenceInDays, startOfDay, isBefore, addYears, addMonths } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Skeleton } from './ui/skeleton';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Calendar as CalendarIcon, Pencil, Trash2, Loader2, TriangleAlert, FileDown, Eye } from 'lucide-react';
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
import { useToast } from '@/hooks/use-toast';
import { cn, formatValidity } from '@/lib/utils';
import { Label } from './ui/label';
import { SheetFilter } from './sheet-filter';
import { ScrollArea } from './ui/scroll-area';
import { Calendar } from './ui/calendar';
import { Input } from './ui/input';
import { Checkbox } from './ui/checkbox';

interface Equipment {
  id: string;
  equipmentType: string;
  brand: string;
  model: string;
  lotCaUiaa: string;
  status: 'operacional' | 'em manutencao' | 'descartado';
  manufacturingDate?: Timestamp;
  purchaseDate?: Timestamp;
  firstUseDate?: Timestamp;
  invoiceNumber?: string;
  purchaseLocation?: string;
  validityYears?: string;
  validityMonths?: string;
  storageLocation: string;
  storageDetails: string;
  lastInspectionDate?: Timestamp;
  nextInspectionDate?: Timestamp;
  discardReason?: string;
  history?: string;
  observations?: string;
}

interface EquipmentReportProps {
  onEdit: (equipment: Equipment, scrollPosition: number) => void;
  preFilter?: {
    status: 'overdue' | 'due_soon' | 'expired';
  };
  initialScrollPosition?: number;
}

function EquipmentDetailContent({ equipment }: { equipment: Equipment }) {
  const expiryDate = useMemo(() => {
    if (!equipment.manufacturingDate || (!equipment.validityYears && !equipment.validityMonths)) {
      return null;
    }
    try {
      let date = equipment.manufacturingDate.toDate();
      if (equipment.validityYears) date = addYears(date, Number(equipment.validityYears));
      if (equipment.validityMonths) date = addMonths(date, Number(equipment.validityMonths));
      return date;
    } catch (error) {
      return null;
    }
  }, [equipment]);

  return (
    <>
      <ScrollArea className="max-h-[70vh] pr-6">
        <div className="space-y-4 py-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
            <div><Label className="font-semibold text-muted-foreground">Tipo</Label><p>{equipment.equipmentType}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Marca</Label><p>{equipment.brand}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Modelo</Label><p>{equipment.model || 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Nº de Série</Label><p>{equipment.lotCaUiaa || 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Data de Fabricação</Label><p>{equipment.manufacturingDate ? format(equipment.manufacturingDate.toDate(), 'dd/MM/yyyy', { locale: ptBR }) : 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Data da Compra</Label><p>{equipment.purchaseDate ? format(equipment.purchaseDate.toDate(), 'dd/MM/yyyy', { locale: ptBR }) : 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Data 1º Utilização</Label><p>{equipment.firstUseDate ? format(equipment.firstUseDate.toDate(), 'dd/MM/yyyy', { locale: ptBR }) : 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Nota Fiscal</Label><p>{equipment.invoiceNumber || 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Local da Compra</Label><p>{equipment.purchaseLocation || 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Tempo de Validade</Label><p>{formatValidity(equipment.validityYears || '', equipment.validityMonths || '') || 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Data de Validade</Label><p>{expiryDate ? format(expiryDate, 'dd/MM/yyyy', { locale: ptBR }) : 'Não calculado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Local Armazenado</Label><p>{equipment.storageLocation || 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Detalhes do Local</Label><p>{equipment.storageDetails || 'Não informado'}</p></div>
            <div><Label className="font-semibold text-muted-foreground">Status</Label><div><Badge className={cn(statusMapping[equipment.status]?.className)}>{statusMapping[equipment.status]?.label || 'Desconhecido'}</Badge></div></div>
            {equipment.status === 'descartado' && equipment.discardReason && (<div className="md:col-span-2"><Label className="font-semibold text-muted-foreground">Motivo da Condenação</Label><p>{equipment.discardReason}</p></div>)}
            {(equipment.history || equipment.observations) && (<div className="md:col-span-2"><Label className="font-semibold text-muted-foreground">Histórico do Equipamento</Label><p className="whitespace-pre-wrap">{equipment.history || equipment.observations}</p></div>)}
            {equipment.history && equipment.observations && (<div className="md:col-span-2"><Label className="font-semibold text-muted-foreground">Observações</Label><p className="whitespace-pre-wrap">{equipment.observations}</p></div>)}
            {equipment.status !== 'descartado' && (<><div><Label className="font-semibold text-muted-foreground">Última Inspeção</Label><p>{equipment.lastInspectionDate ? format(equipment.lastInspectionDate.toDate(), 'dd/MM/yyyy', { locale: ptBR }) : 'Não informado'}</p></div><div><Label className="font-semibold text-muted-foreground">Próxima Inspeção</Label><p>{equipment.nextInspectionDate ? format(equipment.nextInspectionDate.toDate(), 'dd/MM/yyyy', { locale: ptBR }) : 'Não informado'}</p></div></>)}
          </div>
        </div>
      </ScrollArea>
      <div className="flex justify-end pt-2"><DialogClose asChild><Button type="button" variant="secondary">Fechar</Button></DialogClose></div>
    </>
  );
}

const statusMapping: Record<string, { label: string, className: string }> = {
    operacional: { label: 'Operacional', className: 'bg-green-600 text-white' },
    'em manutencao': { label: 'Em Manutenção', className: 'bg-orange-500 text-white' },
    descartado: { label: 'Condenado', className: 'bg-muted text-muted-foreground' }
};

const inspectionStatusOptions = [
    { value: 'overdue', label: 'Vistoria Atrasada' },
    { value: 'due_soon', label: 'À Vencer (próximos 10 dias)' },
    { value: 'expired', label: 'Validade Expirada' },
    { value: 'descartado', label: 'Condenado' },
];

const getInspectionStatus = (nextInspectionDate: Date | null | undefined, clientToday: Date) => {
    if (!nextInspectionDate) {
        return { label: 'Sem data', className: 'bg-gray-400 text-white', isOverdue: false };
    }
    const inspectionDay = startOfDay(nextInspectionDate);
    const daysUntil = differenceInDays(inspectionDay, clientToday);

    if (daysUntil < 0) {
        return { label: 'Vistoria Atrasada', className: 'bg-red-600 text-white', isOverdue: true };
    }
    if (daysUntil === 0) {
        return { label: 'Vistoriar Hoje', className: 'bg-yellow-500 text-black', isOverdue: false };
    }
    if (daysUntil <= 30) {
        return { label: `Vence em ${daysUntil} dia(s)`, className: 'bg-orange-500 text-white', isOverdue: false };
    }
    return { label: `Vence em ${daysUntil} dia(s)`, className: 'bg-green-600 text-white', isOverdue: false };
};


export function EquipmentReport({ onEdit, preFilter, initialScrollPosition }: EquipmentReportProps) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const { profile } = useProfile();
  const { access, ready: accessReady } = useReportAccess(firestore, user?.uid, profile, 'equipamentos', 'equipment-report');
  
  const [equipments, setEquipments] = useState<Equipment[]>([]);
  const [selectedEquipment, setSelectedEquipment] = useState<Equipment | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkInspectionDate, setBulkInspectionDate] = useState<Date | undefined>(undefined);
  const [bulkObservation, setBulkObservation] = useState('');
  const [isUpdatingBulk, setIsUpdatingBulk] = useState(false);
  const [isDeletingBulk, setIsDeletingBulk] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);

  // Filter states
  const [filterType, setFilterType] = useState<string[]>([]);
  const [filterBrand, setFilterBrand] = useState<string[]>([]);
  const [filterModel, setFilterModel] = useState<string[]>([]);
  const [filterStatus, setFilterStatus] = useState<string[]>([]);
  const [filterInspection, setFilterInspection] = useState<string[]>([]);
  const [filterStorageLocation, setFilterStorageLocation] = useState<string[]>([]);
  const [filterLotCaUiaa, setFilterLotCaUiaa] = useState<string>('');

  // Dynamic options for selects
  const [equipmentTypes, setEquipmentTypes] = useState<string[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [locations, setLocations] = useState<string[]>([]);
  const [clientToday, setClientToday] = useState<Date | null>(null);

  const models = useMemo(() => Array.from(new Set(
    equipments
      .map(equipment => equipment.model)
      .filter((model): model is string => Boolean(model?.trim()))
  )).sort((a, b) => a.localeCompare(b)), [equipments]);

  useEffect(() => {
    setClientToday(startOfDay(new Date()));
  }, []);

  useEffect(() => {
    if (preFilter?.status) {
      setFilterInspection([preFilter.status]);
    }
  }, [preFilter]);
  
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

  useEffect(() => {
    if (!selectedEquipment && !isLoading) {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
      const element = document.getElementById('report-top');
      if (element) {
        element.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    }
  }, [selectedEquipment, isLoading]);

  const getSettingsDocRef = useCallback((collectionName: string) => {
    if (!firestore || !user) return null;
    return doc(firestore, 'sgs_genius', user.uid, 'settings', collectionName);
  }, [firestore, user]);

  useEffect(() => {
    const fetchSelectOptions = async (docName: string, setData: (data: string[]) => void, field: 'types' | 'brands' | 'locations') => {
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
    fetchSelectOptions('equipmentTypes', setEquipmentTypes, 'types');
    fetchSelectOptions('equipmentBrands', setBrands, 'brands');
    fetchSelectOptions('locations', setLocations, 'locations');
  }, [getSettingsDocRef]);

  useEffect(() => {
    if (!user || !firestore || !accessReady || !access) return;
    if (profile && profile !== 'admin' && (!access.allowedLocations.length || !access.allowedTypes.length)) {
      setEquipments([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const equipmentsCollectionRef = collection(firestore, 'sgs_genius', user.uid, 'equipments');
    const equipmentsQuery = applyReportAccessQuery(equipmentsCollectionRef, profile, access, 'storageLocation', 'equipmentType');
    
    const unsubscribe = onSnapshot(equipmentsQuery, (querySnapshot) => {
      const equipmentsData = filterByReportAccess(
        querySnapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data(),
          }) as Equipment),
        profile,
        access,
        'storageLocation',
        'equipmentType'
      );
      
      setEquipments(equipmentsData);
      setIsLoading(false);
    }, (error) => {
        console.error("Error fetching real-time equipment:", error);
        toast({
            variant: "destructive",
            title: "Erro de conexão",
            description: "Não foi possível buscar os equipamentos em tempo real."
        });
        setIsLoading(false);
    });
    
    return () => unsubscribe();
  }, [user, firestore, toast, profile, access, accessReady]);

  const handleUpdateInspectionDate = async (equipmentId: string, newDate: Date) => {
    if (!firestore || !user) return;
    
    try {
      const docRef = doc(firestore, 'sgs_genius', user.uid, 'equipments', equipmentId);
      await updateDoc(docRef, {
        nextInspectionDate: Timestamp.fromDate(newDate)
      });
      toast({
        title: 'Sucesso!',
        description: 'Nova data de vistoria programada.',
      });
    } catch (error) {
      console.error("Error updating date:", error);
      toast({
        variant: 'destructive',
        title: 'Erro ao atualizar',
        description: 'Não foi possível salvar a nova data.',
      });
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredEquipments.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredEquipments.map(eq => eq.id)));
    }
  };

  const toggleSelect = (id: string) => {
    const newSelected = new Set(selectedIds);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedIds(newSelected);
  };

  const handleBulkUpdate = async () => {
    if (!firestore || !user || !bulkInspectionDate || selectedIds.size === 0) return;
    
    setIsUpdatingBulk(true);
    try {
      const updates = Array.from(selectedIds).map(id => {
        const docRef = doc(firestore, 'sgs_genius', user.uid, 'equipments', id);
        const equipment = equipments.find(item => item.id === id);
        const observation = bulkObservation.trim();
        const updateData: { nextInspectionDate: Timestamp; history?: string; observations?: string } = {
          nextInspectionDate: Timestamp.fromDate(bulkInspectionDate)
        };

        if (observation) {
          const historyField = equipment?.history ? 'history' : equipment?.observations ? 'observations' : equipment?.history !== undefined ? 'history' : equipment?.observations !== undefined ? 'observations' : 'history';
          const previousHistory = equipment?.history || equipment?.observations || '';
          updateData[historyField] = previousHistory ? `${previousHistory}\n${observation}` : observation;
        }

        return updateDoc(docRef, updateData);
      });
      
      await Promise.all(updates);
      
      toast({
        title: 'Sucesso!',
        description: `${selectedIds.size} equipamentos atualizados.`,
      });
      setSelectedIds(new Set());
      setBulkInspectionDate(undefined);
      setBulkObservation('');
    } catch (error) {
      console.error("Error bulk updating:", error);
      toast({ variant: 'destructive', title: 'Erro ao atualizar', description: 'Falha na atualização em massa.' });
    } finally {
      setIsUpdatingBulk(false);
    }
  };

  // Função para exclusão em massa dos itens selecionados
  const handleBulkDelete = async () => {
    if (!firestore || !user || selectedIds.size === 0) return;

    setIsDeletingBulk(true);
    try {
      const deletes = Array.from(selectedIds).map(id => {
        const docRef = doc(firestore, 'sgs_genius', user.uid, 'equipments', id);
        return deleteDoc(docRef);
      });

      await Promise.all(deletes);

      toast({
        title: 'Sucesso!',
        description: `${selectedIds.size} equipamentos excluídos com sucesso.`,
      });
      setSelectedIds(new Set());
    } catch (error) {
      console.error("Error bulk deleting:", error);
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir',
        description: 'Não foi possível excluir os equipamentos selecionados.',
      });
    } finally {
      setIsDeletingBulk(false);
    }
  };

  const handleDelete = async (equipmentId: string) => {
    if (!firestore || !user) {
      toast({ variant: 'destructive', title: 'Erro', description: 'Usuário não autenticado.'});
      return;
    }
    setIsDeleting(equipmentId);
    try {
      const docRef = doc(firestore, 'sgs_genius', user.uid, 'equipments', equipmentId);
      await deleteDoc(docRef);
      
      toast({ title: 'Sucesso!', description: 'Equipamento excluído com sucesso.' });
    } catch (error) {
      console.error("Error deleting equipment:", error);
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir',
        description: 'Não foi possível excluir o equipamento.',
      });
    } finally {
      setIsDeleting(null);
    }
  };

  const filteredEquipments = useMemo(() => {
    if (!clientToday) return [];
    if (profile && profile !== 'admin' && ![filterType, filterBrand, filterModel, filterStatus, filterInspection, filterStorageLocation].some(filter => filter.length > 0) && !filterLotCaUiaa) return [];
    return equipments.filter(eq => {
      const typeMatch = filterType.length === 0 || filterType.includes(eq.equipmentType);
      const brandMatch = filterBrand.length === 0 || filterBrand.includes(eq.brand);
      const modelMatch = filterModel.length === 0 || filterModel.includes(eq.model);
      const statusMatch = filterStatus.length === 0 || filterStatus.includes(eq.status);
      const inspectionMatch = filterInspection.length === 0 || filterInspection.some(filter => {
        if (filter === 'overdue') {
          return eq.status !== 'descartado' && !!eq.nextInspectionDate && isBefore(eq.nextInspectionDate.toDate(), clientToday);
        }
        if (filter === 'due_soon') {
          if (eq.status === 'descartado' || !eq.nextInspectionDate) return false;
          const daysUntil = differenceInDays(startOfDay(eq.nextInspectionDate.toDate()), clientToday);
          return daysUntil >= 0 && daysUntil <= 10;
        }
        if (filter === 'expired') {
          if (eq.status === 'descartado' || !eq.manufacturingDate || (!eq.validityYears && !eq.validityMonths)) return false;
          try {
            let expiryDate = eq.manufacturingDate.toDate();
            if (eq.validityYears) expiryDate = addYears(expiryDate, Number(eq.validityYears));
            if (eq.validityMonths) expiryDate = addMonths(expiryDate, Number(eq.validityMonths));
            return isBefore(startOfDay(expiryDate), clientToday);
          } catch { return false; }
        }
        if (filter === 'descartado') {
          return eq.status === 'descartado';
        }
        return false;
      });
      const storageLocationMatch = filterStorageLocation.length === 0 || filterStorageLocation.includes(eq.storageLocation);
      const lotCaUiaaMatch = !filterLotCaUiaa || eq.lotCaUiaa?.toLowerCase().startsWith(filterLotCaUiaa.toLowerCase());

      return typeMatch && brandMatch && modelMatch && statusMatch && inspectionMatch && storageLocationMatch && lotCaUiaaMatch;
    }).sort((a,b) => {
        if (a.status === 'descartado' && b.status !== 'descartado') {
          return 1;
        }
        if (a.status !== 'descartado' && b.status === 'descartado') {
          return -1;
        }
        const dateA = a.nextInspectionDate?.toDate()?.getTime() || Infinity;
        const dateB = b.nextInspectionDate?.toDate()?.getTime() || Infinity;
        return dateA - dateB;
    });
  }, [equipments, filterType, filterBrand, filterModel, filterStatus, filterInspection, filterStorageLocation, clientToday, filterLotCaUiaa, profile]);

  const clearFilters = () => {
    setFilterType([]);
    setFilterBrand([]);
    setFilterModel([]);
    setFilterStatus([]);
    setFilterInspection([]);
    setFilterStorageLocation([]);
    setFilterLotCaUiaa('');
  }

  const handleExportToWord = () => {
    if (filteredEquipments.length === 0) {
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

    const groupedByType = new Map<string, Equipment[]>();
    filteredEquipments.forEach(equipment => {
      const type = equipment.equipmentType || 'Sem Tipo';
      const group = groupedByType.get(type) || [];
      group.push(equipment);
      groupedByType.set(type, group);
    });

    const groupsHtml = Array.from(groupedByType.entries()).map(([type, groupEquipments]) => {
      const rowsHtml = groupEquipments.map((equipment, index) => {
        const status = statusMapping[equipment.status]?.label || 'Não informado';
        const storedLocation = equipment.storageLocation || 'Não informado';
        const nextInspection = equipment.nextInspectionDate
          ? format(equipment.nextInspectionDate.toDate(), 'dd/MM/yyyy', { locale: ptBR })
          : 'Não informada';
        const backgroundColor = index % 2 === 0 ? '#FFFFFF' : '#F3F6F4';
        const cellStyle = `background-color: ${backgroundColor}; border: 1px solid #D0D7DE; padding: 7px 8px; vertical-align: middle;`;
        const statusHtml = equipment.status === 'operacional'
          ? `<strong style="color: #15803D; font-weight: bold;">${escapeHtml(status)}</strong>`
          : escapeHtml(status);

        return `
          <tr>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(equipment.equipmentType || 'Sem Tipo')}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(equipment.brand || 'Sem Inf.')}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(equipment.model || 'Não informado')}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(storedLocation)}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${statusHtml}</td>
            <td bgcolor="${backgroundColor}" style="${cellStyle}">${escapeHtml(nextInspection)}</td>
          </tr>
        `;
      }).join('');

      const equipmentNoun = groupEquipments.length === 1 ? 'equipamento' : 'equipamentos';
      const headerStyle = 'background-color: #1B4332; color: #FFFFFF; font-weight: bold; text-align: left; padding: 8px; border: 1px solid #D0D7DE; vertical-align: middle;';

      return `
          <table border="1" bordercolor="#D0D7DE" cellpadding="0" cellspacing="0" width="100%" style="margin: 0 0 18px 0; border-collapse: collapse; table-layout: fixed; font-family: Arial, sans-serif; font-size: 11px; page-break-inside: avoid;">
            <thead>
              <tr>
                <td colspan="6" style="border: 0; padding: 0 0 3px 0; color: #1B4332; font-family: Arial, sans-serif; font-size: 17px; font-weight: bold; line-height: 18px; mso-margin-top-alt: 0; mso-margin-bottom-alt: 0;">${escapeHtml(type)} (${groupEquipments.length} ${equipmentNoun})</td>
              </tr>
              <tr>
                <th width="15%" bgcolor="#1B4332" style="width: 15%; ${headerStyle}">Tipo</th>
                <th width="10%" bgcolor="#1B4332" style="width: 10%; ${headerStyle}">Marca</th>
                <th width="15%" bgcolor="#1B4332" style="width: 15%; ${headerStyle}">Modelo</th>
                <th width="20%" bgcolor="#1B4332" style="width: 20%; ${headerStyle}">Local Armazenado</th>
                <th width="22%" bgcolor="#1B4332" style="width: 22%; ${headerStyle}">Status do Equipamento</th>
                <th width="18%" bgcolor="#1B4332" style="width: 18%; ${headerStyle}">Próxima Inspeção</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
      `;
    }).join('');

    const exportedAt = format(new Date(), 'dd/MM/yyyy, HH:mm:ss', { locale: ptBR });
    const equipmentNoun = filteredEquipments.length === 1 ? 'equipamento' : 'equipamentos';

    const html = `
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="UTF-8">
        <title>Relatório de Equipamentos</title>
      </head>
      <body style="margin: 12mm; color: #1F2933; font-family: Arial, sans-serif;">
        <div style="margin: 0 0 18px; color: #1B4332; font-family: Arial, sans-serif; font-size: 14px; font-weight: bold;">ALMA Guardia</div>
        <h1 style="margin: 0 0 6px; color: #1B4332; font-family: Arial, sans-serif; font-size: 24px; font-weight: bold;">Relatório de Equipamentos</h1>
        <p style="margin: 0 0 18px; color: #52615A; font-family: Arial, sans-serif; font-size: 12px;">Exportado em: ${escapeHtml(exportedAt)}</p>
        <table border="0" cellpadding="12" cellspacing="0" width="100%" bgcolor="#E8F0EC" style="margin: 0 0 24px; border-left: 4px solid #1B4332; background-color: #E8F0EC;">
          <tbody>
            <tr>
              <td bgcolor="#E8F0EC" style="border-left: 4px solid #1B4332; background-color: #E8F0EC; color: #1B4332; font-family: Arial, sans-serif; font-size: 14px; font-weight: bold;">Total de equipamentos na lista: ${filteredEquipments.length} ${equipmentNoun}</td>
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
    link.download = 'relatorio_equipamentos.doc';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenViewDialog = (equipment: Equipment) => {
    setSelectedEquipment(equipment);
  };

  const renderSkeletons = () => (
    Array.from({ length: 5 }).map((_, i) => (
      <TableRow key={i}>
        <TableCell><Skeleton className="h-5 w-24" /></TableCell>
        <TableCell><Skeleton className="h-5 w-24" /></TableCell>
        <TableCell><Skeleton className="h-5 w-24" /></TableCell>
        <TableCell><Skeleton className="h-5 w-24" /></TableCell>
        <TableCell><Skeleton className="h-5 w-20" /></TableCell>
        <TableCell><Skeleton className="h-5 w-24" /></TableCell>
        <TableCell className="text-right"><Skeleton className="h-8 w-8 ml-auto" /></TableCell>
      </TableRow>
    ))
  );

  return (
    <Dialog onOpenChange={(isOpen) => !isOpen && setSelectedEquipment(null)}>
      <div id="report-top" className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Relatório Equipamentos</CardTitle>
            <CardDescription>Filtre e visualize os equipamentos registrados no sistema.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 items-end">
               <div className="space-y-2">
                  <Label>Filtrar por Tipo</Label>
                  <SheetFilter
                      title='Filtrar Tipos'
                      options={equipmentTypes.map(o => ({ value: o, label: o }))}
                      selected={filterType}
                      onChange={setFilterType}
                      disabled={equipmentTypes.length === 0}
                      buttonText='Filtrar por Tipo'
                      filterKey="types"
                      menuId="equipamentos"
                      subMenuId="equipment-report"
                  />
               </div>
               <div className="space-y-2">
                  <Label>Filtrar por Marca</Label>
                  <SheetFilter
                      title='Filtrar Marcas'
                      options={brands.map(o => ({ value: o, label: o }))}
                      selected={filterBrand}
                      onChange={setFilterBrand}
                      disabled={brands.length === 0}
                      buttonText='Filtrar por Marca'
                      filterKey="brands"
                      menuId="equipamentos"
                      subMenuId="equipment-report"
                  />
               </div>
                     <div className="space-y-2">
                      <Label>Filtrar por Modelo</Label>
                      <SheetFilter
                        title='Filtrar Modelos'
                        options={models.map(o => ({ value: o, label: o }))}
                        selected={filterModel}
                        onChange={setFilterModel}
                        disabled={models.length === 0}
                        buttonText='Filtrar por Modelo'
                        filterKey="models"
                        menuId="equipamentos"
                        subMenuId="equipment-report"
                      />
                     </div>
              <div className="space-y-2">
                  <Label>Filtrar por Status</Label>
                  <SheetFilter
                      title='Filtrar Status'
                      options={Object.entries(statusMapping).map(([key, { label }]) => ({ value: key, label: label }))}
                      selected={filterStatus}
                      onChange={setFilterStatus}
                      buttonText='Filtrar por Status'
                      filterKey="status"
                      menuId="equipamentos"
                      subMenuId="equipment-report"
                  />
              </div>
              <div className="space-y-2">
                  <Label>Situação da Vistoria</Label>
                  <SheetFilter
                      title='Filtrar Situação'
                      options={inspectionStatusOptions}
                      selected={filterInspection}
                      onChange={setFilterInspection}
                      buttonText='Filtrar por Situação'
                      filterKey="inspectionStatus"
                      menuId="equipamentos"
                      subMenuId="equipment-report"
                  />
              </div>
              <div className="space-y-2">
                  <Label>Local de Armazenamento</Label>
                   <SheetFilter
                      title='Filtrar por Local'
                      options={locations.map(o => ({ value: o, label: o }))}
                      selected={filterStorageLocation}
                      onChange={setFilterStorageLocation}
                      disabled={locations.length === 0}
                      buttonText='Filtrar por Local'
                      filterKey="locations"
                      menuId="equipamentos"
                      subMenuId="equipment-report"
                   />
              </div>
              <div className="space-y-2">
                <Label htmlFor="lot-filter">Nº de Série</Label>
                <Input
                  id="lot-filter"
                  placeholder="Digite para filtrar..."
                  value={filterLotCaUiaa}
                  onChange={(e) => setFilterLotCaUiaa(e.target.value)}
                />
              </div>
              <Button onClick={clearFilters} variant="outline" className="w-full">Limpar Filtros</Button>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <CardTitle>Resultados</CardTitle>
                <CardDescription>
                  Foram encontrados {filteredEquipments.length} equipamentos.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {profile === 'admin' && selectedIds.size > 0 && (
                    <div className="flex items-center gap-2 mr-4 bg-muted/50 p-1 rounded-md border border-primary/20 animate-in fade-in zoom-in-95">
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button variant="outline" size="sm" className="h-8 gap-2 text-xs">
                                    <CalendarIcon className="h-3.5 w-3.5" />
                                    {bulkInspectionDate ? format(bulkInspectionDate, 'dd/MM/yy') : 'Nova data p/ todos'}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="end">
                                <Calendar
                                    mode="single"
                                    selected={bulkInspectionDate}
                                    onSelect={setBulkInspectionDate}
                                    initialFocus
                                />
                            </PopoverContent>
                        </Popover>
                        <Input
                          value={bulkObservation}
                          onChange={(event) => setBulkObservation(event.target.value)}
                          placeholder="Observação da vistoria (opcional)"
                          aria-label="Observação da vistoria em massa"
                          className="h-8 w-56 text-xs"
                        />
                        <Button size="sm" className="h-8 text-xs" disabled={!bulkInspectionDate || isUpdatingBulk} onClick={handleBulkUpdate}>
                            {isUpdatingBulk ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Atualizar Selecionados'}
                        </Button>

                        {/* Botão de Excluir Selecionados com AlertDialog de confirmação */}
                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button variant="destructive" size="sm" className="h-8 text-xs gap-1.5" disabled={isDeletingBulk}>
                                    {isDeletingBulk ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                                    Excluir Selecionados
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Excluir {selectedIds.size} equipamentos?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                      Esta ação é permanente. Os equipamentos selecionados serão excluídos e não será possível reverter essa ação.
                                    </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                    <AlertDialogAction onClick={handleBulkDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                        Sim, excluir selecionados
                                    </AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    </div>
                )}
                <Button onClick={handleExportToWord} disabled={filteredEquipments.length === 0}>
                    <FileDown className="mr-2 h-4 w-4" />
                    Exportar
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0 md:p-6 md:pt-0">
            <div ref={scrollContainerRef} className="max-h-[65vh] overflow-y-auto md:max-h-none overflow-x-auto">
                <Table>
                <TableHeader className="sticky top-0 bg-card z-10 shadow-sm">
                    <TableRow>
                    <TableHead className="w-[40px]">
                        <Checkbox 
                            checked={filteredEquipments.length > 0 && selectedIds.size === filteredEquipments.length}
                            onCheckedChange={toggleSelectAll}
                        />
                    </TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Marca</TableHead>
                    <TableHead>Modelo</TableHead>
                    <TableHead>Nº de Série</TableHead>
                    <TableHead>Local</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Inspeção</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {isLoading || clientToday === null ? (
                    renderSkeletons()
                    ) : filteredEquipments.length > 0 ? (
                    filteredEquipments.map((eq) => {
                        const statusProps = statusMapping[eq.status] || { label: 'Desconhecido', className: 'bg-gray-400' };
                        const inspectionStatusProps = eq.status === 'descartado' 
                        ? { label: 'Sem vistoria', className: 'bg-muted text-muted-foreground' }
                        : getInspectionStatus(eq.nextInspectionDate?.toDate(), clientToday);
                        
                        return (
                        <TableRow 
                            key={eq.id}
                            className={cn(eq.status === 'descartado' && 'bg-destructive/10 hover:bg-destructive/20')}
                        >
                            <TableCell>
                                <Checkbox 
                                    checked={selectedIds.has(eq.id)}
                                    onCheckedChange={() => toggleSelect(eq.id)}
                                />
                            </TableCell>
                            <TableCell>{eq.equipmentType}</TableCell>
                            <TableCell>{eq.brand}</TableCell>
                            <TableCell>{eq.model || 'Não informado'}</TableCell>
                            <TableCell>{eq.lotCaUiaa || 'Não informado'}</TableCell>
                            <TableCell>{eq.storageLocation}</TableCell>
                            <TableCell><Badge className={cn(statusProps.className)}>{statusProps.label}</Badge></TableCell>
                            <TableCell>
                            {profile === 'admin' ? (
                                <Popover>
                                    <PopoverTrigger asChild>
                                        <button className="focus:outline-none">
                                            <Badge className={cn('flex items-center gap-1.5 cursor-pointer hover:opacity-80 transition-opacity', inspectionStatusProps.className)}>
                                                {inspectionStatusProps.label === 'Vistoria Atrasada' && <TriangleAlert className="h-3.5 w-3.5" />}
                                                {inspectionStatusProps.label}
                                            </Badge>
                                        </button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0" align="start">
                                        <Calendar
                                            mode="single"
                                            selected={eq.nextInspectionDate?.toDate()}
                                            onSelect={(date) => date && handleUpdateInspectionDate(eq.id, date)}
                                            initialFocus
                                        />
                                    </PopoverContent>
                                </Popover>
                            ) : (
                                <Badge className={cn('flex items-center gap-1.5', inspectionStatusProps.className)}>
                                    {inspectionStatusProps.label === 'Vistoria Atrasada' && <TriangleAlert className="h-3.5 w-3.5" />}
                                    {inspectionStatusProps.label}
                                </Badge>
                            )}
                            </TableCell>
                            <TableCell className="text-right">
                            <DialogTrigger asChild>
                               <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-primary" aria-label="Visualizar equipamento" onClick={() => handleOpenViewDialog(eq)}>
                               <Eye className="h-4 w-4" />
                              </Button>
                            </DialogTrigger>
                            {profile === 'admin' && (
                                <>
                                <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-primary" aria-label="Editar equipamento" onClick={() => onEdit(eq, scrollContainerRef.current?.scrollTop || 0)}>
                                    <Pencil className="h-4 w-4" />
                                </Button>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" aria-label="Excluir equipamento" disabled={isDeleting === eq.id}>
                                            {isDeleting === eq.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Você tem certeza?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                            Esta ação excluirá permanentemente o equipamento "{eq.equipmentType} - {eq.brand}".
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => handleDelete(eq.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                                Sim, excluir
                                            </AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                                </>
                            )}
                            </TableCell>
                        </TableRow>
                        );
                    })
                    ) : (
                    <TableRow>
                        <TableCell colSpan={9} className="h-24 text-center">
                        {equipments.length === 0 ? "Nenhum equipamento registrado ainda." : "Nenhum equipamento encontrado com os filtros selecionados."}
                        </TableCell>
                    </TableRow>
                    )}
                </TableBody>
                </Table>
            </div>
          </CardContent>
        </Card>
      </div>
      <DialogContent className="max-w-2xl" onCloseAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Detalhes do Equipamento</DialogTitle>
             <DialogDescription>
              Visualização detalhada do equipamento.
            </DialogDescription>
          </DialogHeader>
          {selectedEquipment && <EquipmentDetailContent equipment={selectedEquipment} />}
      </DialogContent>
    </Dialog>
  );
}