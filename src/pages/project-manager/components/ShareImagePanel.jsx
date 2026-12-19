import React, { useCallback, useEffect, useRef, useState } from 'react';
import Icon from 'components/AppIcon';
import { useToast } from 'context/ToastContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { getSupabase } from 'lib/supabase';
import { firstImageUrl } from 'lib/projectMedia';
import { SHARE_IMAGE_EXT, SHARE_IMAGE_MIME, canvasToBlob, drawShareImage, loadImage, loadShareFonts } from 'lib/shareImage';
import { cleanupProjectMediaUrls, cleanupUploadedMedia, uploadBlob } from 'services/storageService';
import { StatusMark } from 'components/admin/AdminPrimitives';

const pick = (en, ar, lang) => (lang === 'ar' && typeof ar === 'string' && ar.trim() ? ar : en) || '';

/** True for PostgREST's "column not found" error naming a share_image column (migration 010 missing). */
export const isMissingShareColumn = (error) =>
  /PGRST204|column/i.test(`${error?.code || ''} ${error?.message || ''}`) && /share_image/.test(error?.message || '');

const ShareImagePanel = ({ projectId, formData, setFormData, onSaved }) => {
  const { success, error: showError, warning } = useToast();
  const profile = usePortfolioSettings().profile || {};
  const canvases = { en: useRef(null), ar: useRef(null) };
  const [drawing, setDrawing] = useState(true);
  const [saving, setSaving] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);

  // A just-picked file previews from its blob URL, so the share preview
  // matches the cover being saved instead of claiming there is none.
  const coverOf = (images) => {
    for (const img of images || []) {
      const url = typeof img === 'string' ? img : img?.preview || img?.url || img?.src || img?.image;
      if (typeof url === 'string' && url.trim()) return url.trim();
    }
    return '';
  };
  const cover = coverOf(formData.heroImages) || coverOf(formData.screenshots) || firstImageUrl(formData.heroImages);

  const redrawSeqRef = useRef(0);
  const stagedShareUploadsRef = useRef(new Map());
  const saveInFlightRef = useRef(false);
  const redraw = useCallback(async () => {
    const seq = ++redrawSeqRef.current;
    setDrawing(true);
    await loadShareFonts();
    const image = await loadImage(cover);
    if (seq !== redrawSeqRef.current) return; // a newer redraw owns the canvas
    for (const lang of ['en', 'ar']) {
      const canvas = canvases[lang].current;
      if (!canvas) continue;
      drawShareImage(canvas, {
        lang,
        title: pick(formData.title, formData.title_ar, lang),
        description: pick(
          formData.metaDescription || formData.description,
          formData.meta_description_ar || formData.description_ar,
          lang
        ),
        category: formData.category,
        name: pick(profile.full_name, profile.full_name_ar, lang),
        role: pick(profile.title, profile.title_ar, lang),
        image,
      });
    }
    if (seq === redrawSeqRef.current) setDrawing(false);
  }, [
    cover,
    formData.title,
    formData.title_ar,
    formData.description,
    formData.description_ar,
    formData.metaDescription,
    formData.meta_description_ar,
    formData.category,
    profile.full_name,
    profile.full_name_ar,
    profile.title,
    profile.title_ar,
  ]);

  useEffect(() => {
    const timer = setTimeout(redraw, 300);
    return () => clearTimeout(timer);
  }, [redraw]);

  const save = async () => {
    if (!projectId || saveInFlightRef.current) return;
    setSaving(true);
    saveInFlightRef.current = true;
    const revision = redrawSeqRef.current;
    const cleanupStaged = async () => {
      const uploads = [...stagedShareUploadsRef.current.values()].filter((item) => !item.submitted);
      const results = await cleanupUploadedMedia(uploads);
      results.forEach((result) => {
        if (!result.deleted) return;
        for (const [key, upload] of stagedShareUploadsRef.current) {
          if (upload.path === result.path && upload.bucket === result.bucket) stagedShareUploadsRef.current.delete(key);
        }
      });
      return results;
    };
    try {
      const urls = {};
      for (const lang of ['en', 'ar']) {
        const cacheKey = `${projectId}:${revision}:${lang}`;
        let result = stagedShareUploadsRef.current.get(cacheKey);
        if (!result) {
          const blob = await canvasToBlob(canvases[lang].current);
          const suffix = Math.random().toString(36).slice(2) || '0';
          result = await uploadBlob(blob, `share/${projectId}/${lang}-${Date.now()}-${suffix}.${SHARE_IMAGE_EXT}`, SHARE_IMAGE_MIME);
          if (!result.success) throw new Error(result.error || 'Upload failed');
          stagedShareUploadsRef.current.set(cacheKey, result);
        }
        urls[lang] = result.data;
      }
      const supabase = await getSupabase();
      const selected = ['en', 'ar'].map((lang) => stagedShareUploadsRef.current.get(`${projectId}:${revision}:${lang}`));
      selected.forEach((item) => { item.submitted = true; });
      const { data, error, status } = await supabase
        .from('projects')
        .update({ share_image: urls.en, share_image_ar: urls.ar })
        .eq('id', projectId)
        .select('id')
        .maybeSingle();
      if ((status >= 400 && status < 500) || (!error && !data)) {
        selected.forEach((item) => { item.submitted = false; });
      }
      if (error) {
        if (isMissingShareColumn(error)) {
          setNeedsMigration(true);
          await cleanupStaged();
          warning('Images uploaded, but the database needs migration 010 before they can be used.', 8000);
          return;
        }
        throw error;
      }
      if (!data?.id) throw new Error('Share images were not saved because the project row was not updated.');
      for (const [key, upload] of stagedShareUploadsRef.current) {
        if (selected.includes(upload)) stagedShareUploadsRef.current.delete(key);
        else upload.submitted = false;
      }
      await cleanupProjectMediaUrls([formData.shareImage, formData.shareImageAr], projectId);
      await cleanupStaged();
      if (onSaved) {
        onSaved({ shareImage: urls.en, shareImageAr: urls.ar });
      } else {
        setFormData((prev) => ({ ...prev, shareImage: urls.en, shareImageAr: urls.ar }));
      }
      success('Share preview images saved.');
    } catch (err) {
      await cleanupStaged();
      showError(`Could not save share images: ${err.message}`);
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const download = async (lang) => {
    const blob = await canvasToBlob(canvases[lang].current);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `share-${projectId || 'project'}-${lang}.${SHARE_IMAGE_EXT}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const saved = Boolean(formData.shareImage || formData.shareImageAr);

  return (
    <div className="a-panel mt-6" data-share-image-panel>
      <div className="flex flex-wrap items-baseline justify-between gap-3 pb-3 border-b mb-4" style={{ borderColor: 'var(--line)' }}>
        <div>
          <h3 className="a-cond text-lg">Social Share Preview (OG)</h3>
          <p className="text-xs mt-1 max-w-2xl">
            Rendered card for WhatsApp, LinkedIn, X, and Facebook in English and Arabic.
          </p>
        </div>
        <StatusMark
          tone={saved ? 'live' : 'muted'}
          label={saved ? 'Saved' : 'Using Cover Fallback'}
        />
      </div>

      {needsMigration && (
        <p className="mb-4 p-3 border text-xs" style={{ borderColor: 'var(--a-warn)', color: 'var(--a-warn)' }} role="status">
          Apply <code>supabase/migrations/010_project_share_images.sql</code>, then save again.
        </p>
      )}

      {!projectId ? (
        <p className="a-mono py-4">Save the project first to generate OpenGraph preview images.</p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {['en', 'ar'].map((lang) => (
              <figure key={lang} className="min-w-0">
                <figcaption className="a-mono mb-2 flex items-center justify-between">
                  <span>{lang === 'en' ? 'English (/projects/…)' : 'Arabic (/ar/projects/…)'}</span>
                  <button
                    type="button"
                    onClick={() => download(lang)}
                    disabled={drawing}
                    className="a-btn a-btn-ghost !px-2 !py-0.5"
                  >
                    Download JPEG
                  </button>
                </figcaption>
                <canvas
                  ref={canvases[lang]}
                  width={1200}
                  height={630}
                  className="w-full h-auto border bg-[#0b1020]"
                  style={{ borderColor: 'var(--line)', borderRadius: '8px' }}
                  data-share-canvas={lang}
                  aria-label={`${lang === 'en' ? 'English' : 'Arabic'} link preview image`}
                  role="img"
                />
              </figure>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={saving || drawing}
              className="a-btn a-btn-primary"
              data-share-save
            >
              <Icon name="Upload" size={14} />
              <span>{saving ? 'Saving…' : saved ? 'Update Preview Images' : 'Save Preview Images'}</span>
            </button>
            {!cover && <span className="a-mono">No cover image yet; preview uses typography only.</span>}
          </div>
        </>
      )}
    </div>
  );
};

export default ShareImagePanel;
