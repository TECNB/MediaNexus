import { useEffect, useState } from 'react'
import { RefreshCcw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import type { SubtitleCommitFile, SubtitleLanguage, SubtitlePreparation } from '@/types/subtitles'
import { canCommitSubtitleFiles, isRemoteSubtitleConflict, subtitleReplacementCandidates } from './preparation-commit'

type Props = {
  preparation: SubtitlePreparation
  pending: boolean
  onCommit: (files: SubtitleCommitFile[]) => void
  onCancel: () => void
}

const statusLabels = {
  READY: '可写入',
  CONFLICT: '文件冲突',
  UNMATCHED: '未匹配视频',
  AMBIGUOUS: '匹配存在歧义',
}

export function SubtitlePreparationPreview({ preparation, pending, onCommit, onCancel }: Props) {
  const [selectedIds, setSelectedIds] = useState(() => new Set(
    preparation.files.filter((file) => file.status === 'READY').map((file) => file.id),
  ))
  const [languages, setLanguages] = useState<Record<string, SubtitleLanguage>>({})
  const [replacements, setReplacements] = useState<Record<string, string>>(() => Object.fromEntries(
    preparation.files.map((file) => {
      const candidates = subtitleReplacementCandidates(file)
      return [file.id, candidates.length === 1 ? candidates[0] : '']
    }),
  ))
  const [now, setNow] = useState(Date.now)
  const expiresAt = new Date(preparation.expires_at).getTime()
  const expired = !Number.isFinite(expiresAt) || now >= expiresAt
  const selectedFiles = preparation.files.filter((file) => selectedIds.has(file.id))
  const commitFiles: SubtitleCommitFile[] = selectedFiles.map((file) => ({
    id: file.id,
    ...(languages[file.id] === undefined ? {} : { language: languages[file.id] }),
    ...(isRemoteSubtitleConflict(file) ? {
      overwrite: true,
      ...(file.replacement_candidates?.length || replacements[file.id] !== file.final_name
        ? { replace_name: replacements[file.id] } : {}),
    } : {}),
  }))
  const hasBlockedSelection = selectedFiles.some((file) => !canCommitSubtitleFiles(preparation, commitFiles.filter((selected) => selected.id === file.id), false, now))
  const hasDuplicateSelection = !hasBlockedSelection && commitFiles.length > 0
    && !canCommitSubtitleFiles(preparation, commitFiles, false, now)
  const canSubmit = canCommitSubtitleFiles(preparation, commitFiles, pending, now)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <section aria-label="字幕写入预览" className="min-w-0 space-y-4 rounded-[22px] border border-slate-200 bg-white/95 p-4 shadow-shell">
      <div>
        <h2 className="text-sm font-semibold text-slate-950">确认字幕写入预览</h2>
        <p className="mt-1 text-xs text-slate-500">解析未写入远端文件。默认只选择可写入文件，保留已有字幕；勾选“替换并选择”仅授权替换该文件。</p>
        <p className="mt-1 break-all text-xs text-slate-500">目标目录：{preparation.target_path}</p>
        <p role="status" className={expired ? 'mt-1 text-xs text-rose-700' : 'mt-1 text-xs text-slate-500'}>
          {expired ? '预览已过期，请重新解析预览。' : `有效期至 ${new Date(preparation.expires_at).toLocaleString('zh-CN')}`}
        </p>
      </div>

      {preparation.warnings.length > 0 ? (
        <ul className="space-y-1 text-xs text-amber-700">
          {preparation.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
        </ul>
      ) : null}
      {preparation.skipped_entries.length > 0 ? (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer">已跳过 {preparation.skipped_entries.length} 个条目</summary>
          <ul className="mt-2 space-y-1 break-all">
            {preparation.skipped_entries.map((entry, index) => (
              <li key={index}>{typeof entry === 'string' ? entry : JSON.stringify(entry)}</li>
            ))}
          </ul>
        </details>
      ) : null}

      {preparation.files.length === 0 ? <p className="text-sm text-slate-500">原包中没有可预览的字幕文件。</p> : null}
      <div className="space-y-3">
        {preparation.files.map((file, index) => {
          const language = languages[file.id] ?? file.language
          const languageChanged = languages[file.id] !== undefined && languages[file.id] !== file.language
          const remoteConflict = isRemoteSubtitleConflict(file)
          const candidates = subtitleReplacementCandidates(file)
          const replacement = replacements[file.id] ?? ''
          const targetPath = replacement ? `${preparation.target_path.replace(/\/$/, '')}/${replacement}` : null
          const replacementBlocked = remoteConflict && (languageChanged || !file.final_name || !file.video_name || !candidates.includes(replacement))
          return (
            <div key={file.id} className="min-w-0 rounded-2xl border border-slate-200 p-3 text-xs">
              <label className="flex items-start gap-2 text-sm font-medium text-slate-900">
                <input
                  type="checkbox"
                  aria-label={`${remoteConflict ? '替换并选择字幕' : '选择字幕'} ${file.original_path || file.original_name}`}
                  aria-describedby={remoteConflict ? `subtitle-replacement-${index}` : undefined}
                  checked={selectedIds.has(file.id)}
                  disabled={pending || expired || replacementBlocked}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-slate-900"
                  onChange={(event) => {
                    setSelectedIds((current) => {
                      const next = new Set(current)
                      if (event.target.checked) next.add(file.id)
                      else next.delete(file.id)
                      return next
                    })
                  }}
                />
                <span className="min-w-0 break-all">{remoteConflict ? '替换并选择：' : ''}{file.original_path || file.original_name}</span>
              </label>
              <dl className="mt-2 space-y-1 break-all text-slate-600">
                <div><dt className="inline text-slate-400">匹配视频 → </dt><dd className="inline">{file.video_name || '未确定'}</dd></div>
                <div><dt className="inline text-slate-400">最终文件 → </dt><dd className="inline">{file.final_name || '未确定'}</dd></div>
                <div><dt className="inline text-slate-400">大小 / 格式：</dt><dd className="inline">{file.size.toLocaleString()} B / {file.extension}</dd></div>
                <div><dt className="inline text-slate-400">状态：</dt><dd className={file.status === 'READY' ? 'inline text-emerald-700' : 'inline text-amber-700'}>{statusLabels[file.status]} ({file.status})</dd></div>
              </dl>
              {remoteConflict ? (
                <div id={`subtitle-replacement-${index}`} className="mt-3 space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
                  <label htmlFor={`subtitle-replace-target-${index}`} className="block font-medium">选择要替换的已有字幕</label>
                  <SelectControl
                    native
                    id={`subtitle-replace-target-${index}`}
                    aria-label={`选择要替换的已有字幕 ${file.original_path || file.original_name}`}
                    aria-describedby={`subtitle-replacement-${index}`}
                    value={replacement}
                    disabled={pending || expired || languageChanged}
                    onChange={(event) => {
                      setReplacements((current) => ({ ...current, [file.id]: event.target.value }))
                      setSelectedIds((current) => {
                        const next = new Set(current)
                        next.delete(file.id)
                        return next
                      })
                    }}
                  >
                    <option value="">保留已有字幕（请选择替换目标）</option>
                    {candidates.map((candidate) => <option key={candidate} value={candidate}>{candidate}</option>)}
                  </SelectControl>
                  <p className="break-all font-medium">替换目标（旧文件完整路径）：{targetPath || '未选择，保留已有字幕'}</p>
                  <p className="break-all font-medium">写入新文件：{file.final_name || '未确定'}</p>
                  <p>选择目标后，勾选“替换并选择”并确认写入才会替换以上已有字幕；取消勾选则保留原文件。若目标文件发生变化，需重新预览。</p>
                  {languageChanged ? <p role="status">语言已改变，替换授权已撤销。请重新解析预览，或恢复原语言后重新选择目标并勾选。</p> : null}
                </div>
              ) : null}
              <div className="mt-3 space-y-1">
                <label htmlFor={`subtitle-language-${index}`} className="font-medium text-slate-700">字幕语言</label>
                <SelectControl
                  id={`subtitle-language-${index}`}
                  value={language}
                  disabled={pending || expired}
                  onChange={(event) => {
                    setLanguages((current) => ({ ...current, [file.id]: event.target.value as SubtitleLanguage }))
                    if (remoteConflict) {
                      setReplacements((current) => ({ ...current, [file.id]: '' }))
                      setSelectedIds((current) => {
                        const next = new Set(current)
                        next.delete(file.id)
                        return next
                      })
                    }
                  }}
                >
                  <option value="unknown">未知语言</option>
                  <option value="chs">简体中文</option>
                  <option value="cht">繁体中文</option>
                </SelectControl>
                <p className="text-slate-400">识别来源：{file.language_source} {languageChanged ? '· 已手动修改，最终命名由服务端重新确认' : ''}</p>
              </div>
              {file.status !== 'READY' ? (
                <p className="mt-2 text-amber-700">
                  {file.conflict_reason === 'DUPLICATE_CANDIDATE' ? '包内有多个同名候选，请仅选一份，或修改语言后提交。' : file.status === 'AMBIGUOUS' ? '当前不支持手动选择匹配视频，此文件不可提交。' : remoteConflict ? '同视频同语言已有字幕；默认保留，请先选择旧目标，再明确勾选替换。' : file.status === 'CONFLICT' ? '目标文件冲突，此文件不可提交，请重新预览。' : '尚未匹配视频，此文件不可提交，请检查文件名后重新预览。'}
                </p>
              ) : null}
              {file.warnings.map((warning, warningIndex) => <p key={warningIndex} className="mt-1 break-all text-amber-700">{warning}</p>)}
            </div>
          )
        })}
      </div>

      <p role="status" className="text-xs text-slate-500">
        已选择 {selectedFiles.length} 个文件。{hasBlockedSelection ? '所选文件包含不可提交项，请取消选择。' : hasDuplicateSelection ? '所选文件的新文件名或替换目标重复、交叉，请调整选择。' : '请确认语言与视频匹配后写入。'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!canSubmit} onClick={() => {
          if (canCommitSubtitleFiles(preparation, commitFiles, pending)) onCommit(commitFiles)
        }}>
          {pending ? <RefreshCcw className="h-4 w-4 animate-spin" /> : null}
          {pending ? '正在确认写入…' : `确认写入 ${selectedFiles.length} 个文件`}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>取消预览 / 重新解析</Button>
      </div>
    </section>
  )
}
