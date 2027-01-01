// Số đo của DGX Spark từ /api/system/metrics. Nhiều runtime trên cùng máy: lấy máy đầu tiên có số đo.
const percent = (value) => (Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : null);
const share = ({ used_gb: used, total_gb: total } = {}) => (total ? percent((used / total) * 100) : null);
const size = (gb) => (gb >= 1000 ? `${(gb / 1024).toFixed(1)} TB` : `${Math.round(gb)} GB`);

export function machineLoad(metrics) {
  const runtimes = metrics?.runtimes || [];
  const host = runtimes.map(r => r.host).find(h => h?.memory?.total_gb || h?.gpus?.length);
  if (!host) return null;
  const { memory, gpus } = host;
  return {
    gpu: percent(gpus?.[0]?.load_percent),
    gpuName: gpus?.[0]?.name || '',
    temperature: gpus?.[0]?.temperature_c ?? null,
    memory: share(memory),
    memoryLabel: memory?.unified ? 'Bộ nhớ hợp nhất CPU + GPU' : 'Bộ nhớ',
    memoryText: memory?.total_gb ? `${Math.round(memory.used_gb)} / ${Math.round(memory.total_gb)} GB` : 'Chưa có số đo bộ nhớ',
    disks: (host.disks || []).map(d => ({ mount: d.mount, percent: share(d), text: `${size(d.used_gb)} / ${size(d.total_gb)}` })),
  };
}

export const loadedModels = (metrics) => (metrics?.runtimes || []).flatMap(r => (r.models?.loaded || []).map(m => m.name));
