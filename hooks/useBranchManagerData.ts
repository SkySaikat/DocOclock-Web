import { useState, useCallback, useEffect } from 'react';
import { supabase } from '../supabase';
import { useAuth } from '../AuthContext';

export const useBranchManagerData = () => {
  const { profile } = useAuth();
  const [loadError,setLoadError]=useState('');
  const [loading, setLoading] = useState(true);
  const [branch, setBranch] = useState<any | null>(null);
  const [hospital, setHospital] = useState<any | null>(null);
  const [roster, setRoster] = useState<any[]>([]);
  const [sectors, setSectors] = useState<any[]>([]);
  const [doctorRequests, setDoctorRequests] = useState<any[]>([]);
  const [stats, setStats] = useState({ totalDoctors: 0, pendingRequests: 0, totalVisits: 0 });

  const fetchData = useCallback(async () => {
    if (!profile?.branch_id) { setLoading(false); return; }
    setLoading(true);
    try {
      // 1. Fetch branch + hospital
      const { data: branchData } = await supabase
        .from('hospital_branches')
        .select(`*, hospital:hospital_id (id, name, address)`)
        .eq('id', profile.branch_id)
        .single();

      if (!branchData) { setLoading(false); return; }
      setBranch(branchData);
      setHospital(branchData.hospital);

      const {data:workspace,error}=await supabase.rpc('hospital_workspace',{p_hospital:branchData.hospital_id,p_branch:branchData.id});
      if(error)throw error;
      const rosterData={data:workspace.roster},requestData={data:workspace.requests};
      const sectorData=await supabase.from('hospital_sectors').select('*').eq('branch_id',branchData.id).order('name');
      if(sectorData.error)throw sectorData.error;
      setLoadError('');
      setSectors(sectorData.data || []);
      setDoctorRequests(requestData.data || []);

      const doctors = (rosterData.data || []).map((r: any) => r.profiles).filter(Boolean);
      const doctorIds = doctors.map((d: any) => d.id);

      if (doctorIds.length > 0) {
        const visitsCount=workspace.activity.length;

        const rosterRows = rosterData.data || [];
        const rosterWithMeta = rosterRows.map((r: any) => ({
          ...(r.profiles as any),
          sector_id: r.sector_id,
        })).filter(Boolean);

        setRoster(rosterWithMeta);
        setStats({
          totalDoctors: doctors.length,
          pendingRequests: requestData.data?.length || 0,
          totalVisits: visitsCount || 0,
        });
      } else {
        setRoster([]);
        setStats({ totalDoctors: 0, pendingRequests: requestData.data?.length || 0, totalVisits: 0 });
      }
    } catch (error) {
      setLoadError('Branch data could not load. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [profile?.branch_id]);

  const approveRequest = async (requestId: string) => {
    try {
      const req = doctorRequests.find(r => r.id === requestId);
      if (!req) throw new Error('Request not found');

      const {error}=await supabase.rpc('review_hospital_request',{p_request:requestId,p_approve:true});
      if(error)throw error;
      await fetchData();
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  };

  const rejectRequest = async (requestId: string, note: string) => {
    try {
      const {error}=await supabase.rpc('review_hospital_request',{p_request:requestId,p_approve:false,p_note:note});
      if(error)throw error;
      await fetchData();
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  };

  const createSector = async (name: string) => {
    if (!branch || !hospital) return { success: false };
    try {
      const { error } = await supabase.from('hospital_sectors').insert([{
        hospital_id: hospital.id, branch_id: branch.id, name
      }]);
      if (error) throw error;
      await fetchData();
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  };

  useEffect(() => { fetchData(); }, [fetchData]);

  return {
    loading, loadError,
    branch,
    hospital,
    roster,
    sectors,
    doctorRequests,
    stats,
    approveRequest,
    rejectRequest,
    createSector,
    refreshData: fetchData,
  };
};
