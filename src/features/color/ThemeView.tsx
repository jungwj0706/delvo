import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Columns2, PanelTop } from 'lucide-react';
import { colorApi } from '../../api';
import type { Project } from '../../model';
import { Badge, Button, Modal } from '../../ui';
import { ColorField } from './ColorField';
import { roles } from './model';
import type { ColorChange, Mode, Role, Theme, Themes } from './model';

const modeLabel = { light: '라이트', dark: '다크' } as const;
const roleList = Object.keys(roles) as Role[];

export function ThemeView({ project, save, goToPalette, goToContrast }: {
  project: Project; save: (change: ColorChange, onSuccess?: () => void) => Promise<void>;
  goToPalette: () => void; goToContrast: (fg: string, bg: string) => void;
}) {
  const [mode, setMode] = useState<Mode>('light');
  const [sideBySide, setSideBySide] = useState(true);
  const [reading, setReading] = useState<{ at: number; themes: Themes; issues: number }>();
  const [edit, setEdit] = useState<{ mode: Mode; role: Role; value: string }>();
  const [error, setError] = useState('');
  const { id, updatedAt } = project;
  useEffect(() => {
    let active = true;
    Promise.all([colorApi.themes(id), colorApi.issues(id)]).then(([themes, issues]) => {
      if (active) { setReading({ at: updatedAt, themes, issues }); setError(''); }
    }).catch(error => { if (active) setError(String(error)); });
    return () => { active = false; };
  }, [id, updatedAt]);
  if (project.colors.groups.length === 0) return <div className="panel empty-state">
    <div className="empty-icon"><PanelTop size={22} /></div><h2>테마의 기본 색상을 만들어 보세요</h2>
    <p className="muted">브랜드 팔레트에서 라이트와 다크 시맨틱 토큰을 생성합니다.</p>
    <Button variant="primary" onClick={goToPalette}>팔레트로 이동</Button>
  </div>;
  if (!reading) return <p role="status" className="muted p-6">{error || '테마를 계산하는 중…'}</p>;
  const { themes, issues } = reading;
  return <div className="theme-layout">
    <section>
      <h2>시맨틱 색상 토큰</h2><p className="muted mt-2 mb-5">라이트와 다크 테마의 색상 역할을 관리합니다.</p>
      <div className="panel">
        <table className="data-table theme-table"><thead><tr><th>토큰</th><th>라이트</th><th>다크</th></tr></thead>
          <tbody>{roleList.map(role => <tr key={role}><th scope="row">{roles[role]}</th>
            {(['light', 'dark'] as const).map(mode => <td key={mode}>
              <button className="theme-value" type="button" aria-label={`${modeLabel[mode]} ${roles[role]} 편집`}
                onClick={() => setEdit({ mode, role, value: themes[mode][role] })}>
                <span className="token-chip" style={{ background: themes[mode][role] }} /><code>{themes[mode][role]}</code>
              </button>
            </td>)}</tr>)}</tbody></table>
        <p className="muted p-3">토큰 값을 선택하면 색상을 수정할 수 있습니다.</p>
      </div>
      <div className="actions mt-4"><Badge tone={issues ? 'warning' : 'success'}>배경 대비 미달 {issues}개</Badge>
        <Button onClick={() => goToContrast(themes[mode].primary, themes[mode].background)}>기본 색상 대비 확인</Button></div>
    </section>
    <section className="min-w-0">
      <div className="section-line mb-5">
        <div className="actions">{(['light', 'dark'] as const).map(item =>
          <Button key={item} variant={mode === item ? 'primary' : 'default'} aria-pressed={mode === item} onClick={() => setMode(item)}>{modeLabel[item]}</Button>)}</div>
        <Button aria-pressed={sideBySide} onClick={() => setSideBySide(value => !value)}><Columns2 size={14} />
          {sideBySide ? '선택한 테마만 보기' : '나란히 보기'}</Button>
      </div>
      <div className={`theme-previews ${sideBySide ? 'theme-previews-both' : ''}`}>
        {(sideBySide ? ['light', 'dark'] as const : [mode]).map(item =>
          <div key={item}><p className="muted mb-2">{modeLabel[item]} {mode === item && <span className="sr-only">선택됨</span>}</p>
            <ThemePreview name={project.name} theme={themes[item]} mode={item} /></div>)}
      </div>
    </section>
    {edit && <Modal title={`${modeLabel[edit.mode]} · ${roles[edit.role]}`} description="시맨틱 토큰의 색상을 수정하세요." onClose={() => setEdit(undefined)}
      footer={<>
        {(edit.mode === 'light' ? project.colors.lightOverrides : project.colors.darkOverrides)[edit.role] &&
          <Button onClick={() => void save({ kind: 'semantic', mode: edit.mode, role: edit.role, input: null }, () => setEdit(undefined))}>자동값으로 복원</Button>}
        <Button onClick={() => setEdit(undefined)}>취소</Button>
        <Button variant="primary" onClick={() => void save({ kind: 'semantic', mode: edit.mode, role: edit.role, input: edit.value }, () => setEdit(undefined))}>토큰 저장</Button>
      </>}>
      <ColorField label="토큰 색상" value={edit.value} onChange={value => setEdit({ ...edit, value })} />
    </Modal>}
  </div>;
}

function ThemePreview({ name, theme, mode }: { name: string; theme: Theme; mode: Mode }) {
  const style = Object.fromEntries(Object.entries(theme).map(([role, value]) => [`--preview-${role}`, value])) as CSSProperties;
  return <article className="theme-preview" style={style}>
    <h3 className="text-lg">{name}</h3><div className="theme-preview-nav">대시보드　거래 내역　자산 관리</div>
    <h3 className="text-lg mt-6">안녕하세요, 지민님</h3>
    <p className="theme-secondary mt-2">오늘의 자산 현황을 확인하세요.</p>
    <div className="theme-balance"><small>총 자산</small><strong>₩ 12,450,000</strong><span>지난달 대비 +8.2%</span></div>
    <b>계좌 이름</b><div className="theme-preview-field">내 월급 통장</div>
    <div className="theme-preview-button" style={{ color: mode === 'light' ? '#fff' : '#10121a' }}>계좌 추가하기</div>
    <div className="theme-preview-badge">연결됨</div>
    <p className="theme-secondary mt-5 text-xs">자산 정보는 안전하게 보관됩니다.</p>
  </article>;
}
