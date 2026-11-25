import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { colorApi } from '../../api';
import type { ProjectActions, View } from '../../model';
import { Button, PageHead } from '../../ui';
import { CodeExport } from '../CodeExport';
import { ContrastView } from './ContrastView';
import { Palette } from './Palette';
import { ThemeView } from './ThemeView';
import { defaultColor } from './model';
import type { ColorChange, ColorExport, ExportOptions } from './model';

const tabs = { palette: '팔레트', theme: '테마', contrast: '대비 검사' } as const;
type Tab = keyof typeof tabs;

export function ColorEngine({ view, navigate, ...actions }: ProjectActions & {
  view: Tab; navigate: (view: View) => void;
}) {
  const [exporting, setExporting] = useState(false);
  const [compare, setCompare] = useState<{ fg: string; bg: string }>();
  const { project, run, notify, update } = actions;
  const primary = project.colors.groups.find(group => group.id === 'primary')?.seed;
  const save = (change: ColorChange, onSuccess?: () => void) => run(async () => {
    const saved = await colorApi.change(project.id, change);
    update(saved);
    notify(saved.activities[0].message);
    onSuccess?.();
  }, true);
  const goToContrast = (fg: string, bg = '#FFFFFF') => { setCompare({ fg, bg }); navigate('contrast'); };
  return <div className="page color-page">
    <PageHead title="컬러 엔진" description="브랜드 색상에서 검증된 색상 시스템까지"
      actions={<Button variant="primary" disabled={!project.colors.groups.length} onClick={() => setExporting(true)}><Download size={14} /> 색상 내보내기</Button>} />
    <nav className="engine-tabs" aria-label="컬러 엔진 메뉴">
      {(Object.entries(tabs) as [Tab, string][]).map(([tab, label]) => <button key={tab} type="button"
        className={tab === view ? 'engine-tab-active' : ''} aria-current={tab === view ? 'page' : undefined} onClick={() => navigate(tab)}>{label}</button>)}
    </nav>
    {view === 'palette' && <Palette {...actions} save={save} useForContrast={goToContrast} />}
    {view === 'theme' && <ThemeView project={project} save={save} goToPalette={() => navigate('palette')} goToContrast={goToContrast} />}
    {view === 'contrast' && <ContrastView initial={compare ?? { fg: primary ?? defaultColor, bg: '#FFFFFF' }} primary={primary} save={save} notify={notify} />}
    {exporting && <ColorExportDialog project={project} run={run} onClose={() => setExporting(false)} />}
  </div>;
}

function ColorExportDialog({ project, run, onClose }: Pick<ProjectActions, 'project' | 'run'> & { onClose: () => void }) {
  const [options, setOptions] = useState<ExportOptions>({ format: 'css', primary: true, semantic: true, other: false });
  const [preview, setPreview] = useState<{ options: ExportOptions; file: ColorExport }>();
  const [error, setError] = useState('');
  const file = preview?.options === options ? preview.file : undefined;
  useEffect(() => {
    let active = true;
    colorApi.export(project.id, options).then(file => {
      if (active) { setPreview({ options, file }); setError(''); }
    }).catch((error: unknown) => { if (active) setError(String(error)); });
    return () => { active = false; };
  }, [project.id, options]);
  return <CodeExport title="색상 내보내기" description="선택한 색상 토큰을 개발 환경에 적용하세요."
    file={file?.count ? file : undefined} summary={error || (file ? `${file.count}개 토큰 선택됨 · UTF-8` : '토큰을 준비하는 중…')}
    onClose={onClose} run={run}>
    <div className="actions mb-5">{([
      ['css', 'CSS Variables'], ['json', 'JSON Design Tokens'], ['tailwind', 'Tailwind CSS'],
    ] as const).map(([format, name]) => <Button key={format} variant={options.format === format ? 'primary' : 'default'}
      aria-pressed={options.format === format} onClick={() => setOptions({ ...options, format })}>{name}</Button>)}</div>
    <fieldset className="mb-5"><legend className="font-semibold mb-3">내보낼 토큰</legend><div className="actions">
      {([
        ['primary', '기본 팔레트 (11)'], ['semantic', '시맨틱 토큰 (20)'],
        ['other', `보조 색상 (${Math.max(0, project.colors.groups.length - 1) * 11})`],
      ] as const).map(([key, label]) => <label key={key} className="flex items-center gap-1.5 mr-1">
        <input type="checkbox" checked={options[key]} onChange={event => setOptions({ ...options, [key]: event.target.checked })} />{label}
      </label>)}
    </div></fieldset>
  </CodeExport>;
}
