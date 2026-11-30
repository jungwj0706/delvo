import { useEffect, useState } from 'react';
import { Copy, LockKeyhole, Plus } from 'lucide-react';
import { api, colorApi } from '../../api';
import type { ProjectActions } from '../../model';
import { Badge, Button, Field, Modal } from '../../ui';
import { ColorField } from './ColorField';
import { defaultColor, formatRatio, hexColor, steps } from './model';
import type { ColorChange, Inspection } from './model';

export function Palette({ project, run, notify, save, useForContrast }: ProjectActions & {
  save: (change: ColorChange, onSuccess?: () => void) => Promise<void>;
  useForContrast: (color: string) => void;
}) {
  const groups = project.colors.groups;
  const [groupId, setGroupId] = useState('primary');
  const group = groups.find(group => group.id === groupId) ?? groups[0];
  const [draft, setDraft] = useState<{ id: string; input: string }>();
  const [step, setStep] = useState(500);
  const [dialog, setDialog] = useState<'group' | 'lock'>();
  const [groupName, setGroupName] = useState('');
  const [newColor, setNewColor] = useState(defaultColor);
  const [reading, setReading] = useState<{ key: string; result: Inspection }>();
  const [baseReading, setBaseReading] = useState<{ key: string; result: Inspection }>();
  const seed = group?.seed ?? defaultColor;
  const seedValue = draft?.id === groupId ? draft.input : seed;
  const selected = group?.scale[step] ?? seed;
  useEffect(() => {
    let active = true;
    colorApi.inspect(selected).then(result => { if (active) setReading({ key: selected, result }); }).catch(() => {});
    return () => { active = false; };
  }, [selected]);
  useEffect(() => {
    let active = true;
    colorApi.inspect(seed).then(result => { if (active) setBaseReading({ key: seed, result }); }).catch(() => {});
    return () => { active = false; };
  }, [seed]);
  const info = reading?.key === selected ? reading.result.info : undefined;
  const base = baseReading?.key === seed ? baseReading.result : undefined;
  const bench = base?.comparison;
  const mappedCount = bench?.filter(row => row.oklch_gamut_mapped).length;
  return <div className="palette-layout">
    <section className="panel palette-controls">
      <h2>브랜드 색상</h2>
      <p className="muted mt-2">기준 색상으로 11단계를 생성합니다.</p>
      <div className="brand-swatch" style={{ background: hexColor(seedValue) ? seedValue : seed }} />
      <form className="grid gap-3" onSubmit={event => {
        event.preventDefault();
        void save({ kind: 'generate', id: group?.id ?? 'primary', input: seedValue }, () => { setStep(500); setDraft(undefined); });
      }}>
        <ColorField label="HEX 또는 RGB" stacked pickerLabel="색상 선택" value={seedValue} onChange={input => setDraft({ id: groupId, input })} />
        <Button type="submit" variant="primary">색상 단계 생성</Button>
      </form>
      {base && <div className="color-space">
        <h3>색상 공간</h3><p className="muted mt-1">OKLCH · 지각적 균일성</p>
        <dl><dt>L 밝기</dt><dd>{(base.info.oklch.l * 100).toFixed(1)}%</dd>
          <dt>C 채도</dt><dd>{base.info.oklch.c.toFixed(3)}</dd><dt>H 색상각</dt><dd>{base.info.oklch.h.toFixed(1)}°</dd></dl>
      </div>}
    </section>
    <div className="min-w-0">
      <div className="section-line color-groups">
        <div className="actions"><span className="muted mr-2">색상 그룹</span>
          {(groups.length ? groups : [{ id: 'primary', name: '기본' }]).map(item =>
            <Button key={item.id} variant={item.id === groupId ? 'primary' : 'default'} aria-pressed={item.id === groupId}
              onClick={() => { setGroupId(item.id); setStep(500); setDraft(undefined); }}>{item.name}</Button>)}</div>
        <Button onClick={() => { setGroupName(''); setNewColor(seed); setDialog('group'); }}><Plus size={14} /> 그룹 추가</Button>
      </div>
      {group ? <>
        <div className="section-line mb-3"><h2>{group.name} 색상 스케일</h2><span className="muted">11개 토큰 · OKLCH 기반</span></div>
        <div className="swatch-grid">{steps.map(value => <button type="button" key={value} title={group.scale[value]}
          aria-pressed={value === step} className="scale-swatch" onClick={() => setStep(value)}>
          <span className="scale-block" style={{ background: group.scale[value] }} />
          <span className="scale-id"><b>{value}</b>{value === 500 ? <small>기준</small> : group.locks[value] && <LockKeyhole size={11} />}</span>
          <code>{group.scale[value]}</code>
        </button>)}</div>
        <div className="panel swatch-detail">
          <div className="swatch-chip" style={{ background: selected }} />
          <div className="min-w-0 flex-1"><h3>{group.name} / {step}</h3>
            <div className="color-data"><code>HEX {selected}</code>{info && <>
              <code>RGB {info.rgb.join(', ')}</code>
              <code>OKLCH {(info.oklch.l * 100).toFixed(1)}% {info.oklch.c.toFixed(3)} {info.oklch.h.toFixed(1)}°</code>
              <code>HSL {info.hsl[0].toFixed(0)}° {(info.hsl[1] * 100).toFixed(0)}% {(info.hsl[2] * 100).toFixed(0)}%</code>
              <code>흰색 대비 {formatRatio(info.whiteContrast)}</code>
            </>}</div>
          </div>
          <div className="actions">
            {step !== 500 && <Button onClick={() => { setNewColor(selected); setDialog('lock'); }}>
              <LockKeyhole size={13} /> {group.locks[step] ? '고정 편집' : '단계 고정'}
            </Button>}
            <Button onClick={() => void run(async () => { await api.copy(selected); notify(`${selected}을 복사했습니다.`); })}>
              <Copy size={13} /> HEX 복사
            </Button>
          </div>
        </div>
        <h2 className="mb-4 mt-8">실제 UI 미리보기</h2>
        <section className="panel palette-preview">
          <div><h3 className="text-base">내 프로젝트</h3><p className="muted mt-3">선택한 색상을 UI에 적용한 예시입니다.</p>
            <div className="actions mt-6">
              <span className="button preview-button" style={{ background: selected, color: info && info.blackContrast > info.whiteContrast ? '#000' : '#fff' }}>변경 사항 저장</span>
              <span className="button preview-button">취소</span><Badge tone="blue">활성</Badge>
            </div>
          </div>
          <div className="grid content-start gap-4">
            <div className="preview-input">프로젝트 이름</div>
            <div className="preview-nav" style={{ background: `color-mix(in srgb, ${selected} 12%, white)` }}>개요</div>
            <Button className="justify-self-end" onClick={() => useForContrast(selected)}>이 색상 대비 검사</Button>
          </div>
        </section>
        {base && <details className="panel color-details"><summary>조화 색상 후보</summary><div className="harmony-grid">
          {base.harmony.map(harmony => <section key={harmony.name}><h3>{harmony.name}</h3>
            <div className="actions mt-2">{harmony.colors.map((color, index) =>
              <Button key={index} title={`${color}을 새 그룹에 사용`} onClick={() => { setNewColor(color); setGroupName(''); setDialog('group'); }}>
                <span className="token-chip" style={{ background: color }} /><code>{color}</code>
              </Button>)}</div></section>)}
        </div></details>}
        {bench && <details className="panel color-details"><summary>스케일 실험 · RGB와 OKLCH 비교</summary>
          <p className="muted mt-3">보정 전 sRGB 표현 범위를 벗어난 단계는 OKLCH {mappedCount}개, RGB 0개입니다. 범위를 벗어난 단계는 채도를 낮춰 표시합니다.</p>
          <div className="table-scroll"><table className="data-table mt-3"><thead><tr><th>단계</th><th>OKLCH</th><th>밝기 / 색 차이</th><th>OKLCH 범위</th><th>RGB</th><th>밝기 / 색 차이</th></tr></thead>
            <tbody>{bench.map(row => <tr key={row.step}><th scope="row">{row.step}</th>
              <td><span className="token-chip" style={{ background: row.oklch.hex }} /> {row.oklch.hex}</td>
              <td>{row.oklch.oklch.l.toFixed(3)} / {row.oklch_delta.toFixed(3)}</td>
              <td>{row.oklch_gamut_mapped ? <Badge tone="warning">범위 초과 · 보정</Badge> : '범위 안'}</td>
              <td><span className="token-chip" style={{ background: row.rgb.hex }} /> {row.rgb.hex}</td>
              <td>{row.rgb.oklch.l.toFixed(3)} / {row.rgb_delta.toFixed(3)}</td></tr>)}</tbody></table></div>
        </details>}
      </> : <div className="panel empty-state palette-empty"><h2>첫 번째 팔레트를 만들어 보세요</h2>
        <p className="muted">브랜드 색상을 입력하면 밝은 색부터 어두운 색까지 11단계가 만들어집니다.</p></div>}
    </div>
    {dialog === 'group' && <Modal title="색상 그룹 추가" description="기준 색상과 그룹 이름을 선택하세요." onClose={() => setDialog(undefined)}
      footer={<><Button onClick={() => setDialog(undefined)}>취소</Button><Button variant="primary" type="submit" form="color-group">그룹 추가</Button></>}>
      <form id="color-group" className="grid gap-4" onSubmit={event => {
        event.preventDefault();
        void save({ kind: 'add', name: groupName, input: newColor }, () => {
          const id = groups.length === 0 ? 'primary' : ({ 보조: 'secondary', 강조: 'accent', 중립: 'neutral' } as Record<string, string>)[groupName.trim()] ?? `group-${groups.length}`;
          setGroupId(id); setDraft(undefined); setStep(500); setDialog(undefined);
        });
      }}>
        <Field label="그룹 이름"><input autoFocus required value={groupName} maxLength={24} placeholder="예: 보조" onChange={event => setGroupName(event.target.value)} /></Field>
        <ColorField label="기준 색상" value={newColor} onChange={setNewColor} />
      </form>
    </Modal>}
    {dialog === 'lock' && group && <Modal title={`${step} 단계 고정`} description="색상을 고정하면 팔레트를 다시 생성해도 이 값을 유지합니다." onClose={() => setDialog(undefined)}
      footer={<>
        {group.locks[step] && <Button onClick={() => void save({ kind: 'lock', id: group.id, step, input: null }, () => setDialog(undefined))}>고정 해제</Button>}
        <Button onClick={() => setDialog(undefined)}>취소</Button>
        <Button variant="primary" onClick={() => void save({ kind: 'lock', id: group.id, step, input: newColor }, () => setDialog(undefined))}>색상 고정</Button>
      </>}><ColorField label="단계 색상" value={newColor} onChange={setNewColor} /></Modal>}
  </div>;
}
