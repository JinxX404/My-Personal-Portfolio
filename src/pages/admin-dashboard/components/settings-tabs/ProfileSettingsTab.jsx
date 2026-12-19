import React, { useEffect, useRef, useState } from 'react';
import { whatsappNumber } from 'lib/whatsapp.mjs';
import Icon from 'components/AppIcon';
import Image from 'components/AppImage';
import BilingualField from 'components/admin/BilingualField';
import { cleanupUploadedMedia, uploadImage, uploadPortfolioAsset } from 'services/storageService';
import { isSupabaseConfigured } from 'lib/supabase';
import { useToast } from 'context/ToastContext';

const ProfileSettingsTab = ({ settings, onChange, onMediaUploaded = () => {}, mediaResetVersion = 0, langMode = 'both' }) => {
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCv, setUploadingCv] = useState(false);
  const uploadGenerationRef = useRef(0);
  const toast = useToast();

  useEffect(() => {
    return () => { uploadGenerationRef.current += 1; };
  }, [mediaResetVersion]);

  const handleImageUpload = async (file, field) => {
    if (!file) return null;
    if (!isSupabaseConfigured()) {
      toast.error('Supabase is not configured. Upload unavailable.');
      return null;
    }
    setUploadingAvatar(true);
    const uploadGeneration = uploadGenerationRef.current;
    try {
      const result = await uploadImage(file, 'profile', field);
      if (!result.success) {
        toast.error(result.error || 'Error uploading image.');
        return null;
      }
      if (uploadGeneration !== uploadGenerationRef.current) {
        await cleanupUploadedMedia([result]);
        return null;
      }
      onMediaUploaded(result);
      return result;
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCvUpload = async (file) => {
    if (!file) return;
    if (!isSupabaseConfigured()) {
      toast.error('Supabase is not configured. Upload unavailable.');
      return;
    }

    if (file.type !== 'application/pdf') {
      toast.warning('Please upload a PDF file.');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.warning('CV file size must be less than 10MB.');
      return;
    }

    setUploadingCv(true);
    const uploadGeneration = uploadGenerationRef.current;
    try {
      const result = await uploadPortfolioAsset(file);
      if (!result.success) throw new Error(result.error || 'Upload failed.');
      if (uploadGeneration !== uploadGenerationRef.current) {
        await cleanupUploadedMedia([result]);
        return;
      }
      onMediaUploaded(result);
      onChange((current) => ({ ...current, cv_url: result.data }));
      toast.success('CV uploaded. Save section to publish.');
    } catch (error) {
      console.error('Error uploading CV:', error);
      toast.error('Failed to upload CV. Please try again.');
    } finally {
      setUploadingCv(false);
    }
  };

  return (
    <div className="a-panel">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <h2 className="a-cond text-lg">Profile Information</h2>
        <span className="a-mono">HOME · ABOUT · CONTACT</span>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {/* Avatar */}
        <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center gap-6 pb-6 border-b" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center gap-4">
            <Image
              src={settings.avatar || '/assets/images/no_image.png'}
              alt="Avatar"
              width={80}
              height={80}
              className="w-20 h-20 object-cover border shrink-0"
              style={{ borderColor: 'var(--line)', borderRadius: '10px' }}
            />
            <label className={`a-btn a-btn-secondary cursor-pointer a-upload-label ${uploadingAvatar ? 'opacity-50 pointer-events-none' : ''}`}>
              <Icon name="Camera" size={14} />
              <span>{uploadingAvatar ? 'Uploading…' : 'Upload Photo'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={uploadingAvatar}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) {
                    const result = await handleImageUpload(file, 'avatars');
                    if (result) onChange((current) => ({ ...current, avatar: result.data }));
                  }
                }}
              />
            </label>
          </div>
          <div className="flex-1 min-w-0">
            <label className="a-label" htmlFor="profile-avatar-url">Or paste image URL</label>
            <input
              id="profile-avatar-url"
              type="text"
              value={settings.avatar || ''}
              onChange={(e) => onChange({ ...settings, avatar: e.target.value })}
              placeholder="https://…"
            />
            <p className="text-xs mt-2" style={{ color: 'var(--mute)' }}>
              Used in Person search metadata. This photo is not shown on the public page.
            </p>
          </div>
        </div>

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Full Name"
          required
          value={settings.full_name}
          valueAr={settings.full_name_ar}
          onChange={(value) => onChange({ ...settings, full_name: value })}
          onChangeAr={(value) => onChange({ ...settings, full_name_ar: value })}
          placeholder="Moataz Mohammed"
          placeholderAr="الاسم بالعربية"
        />

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Professional Title"
          required
          value={settings.title}
          valueAr={settings.title_ar}
          onChange={(value) => onChange({ ...settings, title: value })}
          onChangeAr={(value) => onChange({ ...settings, title_ar: value })}
          placeholder="Full-Stack .NET Developer"
          placeholderAr="المسمى المهني"
        />

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Tagline / Headline"
          value={settings.tagline}
          valueAr={settings.tagline_ar}
          onChange={(value) => onChange({ ...settings, tagline: value })}
          onChangeAr={(value) => onChange({ ...settings, tagline_ar: value })}
          placeholder="Let's Build What You Imagine"
          placeholderAr="العبارة التعريفية"
        />

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Bio / About"
          multiline
          rows={5}
          value={settings.bio}
          valueAr={settings.bio_ar}
          onChange={(value) => onChange({ ...settings, bio: value })}
          onChangeAr={(value) => onChange({ ...settings, bio_ar: value })}
          placeholder="Tell your story..."
          placeholderAr="نبذة عنك..."
        />

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Home Intro"
          hint="(first paragraph visitors see on Home)"
          multiline
          rows={3}
          value={settings.intro}
          valueAr={settings.intro_ar}
          onChange={(value) => onChange({ ...settings, intro: value })}
          onChangeAr={(value) => onChange({ ...settings, intro_ar: value })}
          placeholder="I design and build web applications..."
          placeholderAr="مقدمة الصفحة الرئيسية..."
        />

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="About Hero Line"
          multiline
          rows={2}
          value={settings.hero_bio}
          valueAr={settings.hero_bio_ar}
          onChange={(value) => onChange({ ...settings, hero_bio: value })}
          onChangeAr={(value) => onChange({ ...settings, hero_bio_ar: value })}
          placeholder="Short sentence under your name on About"
          placeholderAr="جملة قصيرة في صفحة عني"
        />

        <BilingualField
          mode={langMode}
          label="Experience Label"
          value={settings.experience_label}
          valueAr={settings.experience_label_ar}
          onChange={(value) => onChange({ ...settings, experience_label: value })}
          onChangeAr={(value) => onChange({ ...settings, experience_label_ar: value })}
          placeholder="2 years"
          placeholderAr="3 سنوات"
        />

        <BilingualField
          mode={langMode}
          label="Experience, Mobile Line"
          value={settings.experience_detail}
          valueAr={settings.experience_detail_ar}
          onChange={(value) => onChange({ ...settings, experience_detail: value })}
          onChangeAr={(value) => onChange({ ...settings, experience_detail_ar: value })}
          placeholder="2 years of experience"
          placeholderAr="3 سنوات خبرة"
        />

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Contact Headline"
          multiline
          rows={2}
          value={settings.contact_headline}
          valueAr={settings.contact_headline_ar}
          onChange={(value) => onChange({ ...settings, contact_headline: value })}
          onChangeAr={(value) => onChange({ ...settings, contact_headline_ar: value })}
          placeholder="Email is the easiest way to reach me."
          placeholderAr="البريد الإلكتروني هو أسهل طريقة للتواصل معي."
        />

        {/* Contact coordinates */}
        <div>
          <label className="a-label" htmlFor="profile-email">
            Email Address <span style={{ color: 'var(--acc)' }}>*</span>
          </label>
          <input
            id="profile-email"
            type="email"
            value={settings.email || ''}
            onChange={(e) => onChange({ ...settings, email: e.target.value })}
            placeholder="you@example.com"
          />
        </div>

        <div>
          <label className="a-label" htmlFor="profile-phone">Phone Number</label>
          <input
            id="profile-phone"
            type="tel"
            value={settings.phone || ''}
            onChange={(e) => onChange({ ...settings, phone: e.target.value })}
            placeholder="+20 10 0000 0000"
          />
          <p className="text-xs mt-1">Shown as a tel: link on Contact. Leave empty to hide.</p>
        </div>

        <div>
          <label className="a-label" htmlFor="profile-whatsapp">WhatsApp Number</label>
          <input
            id="profile-whatsapp"
            type="tel"
            dir="ltr"
            value={settings.whatsapp || ''}
            onChange={(e) => onChange({ ...settings, whatsapp: e.target.value })}
            placeholder="+20 100 000 0000"
            aria-describedby="profile-whatsapp-hint"
          />
          <p
            id="profile-whatsapp-hint"
            className="text-xs mt-1"
            style={settings.whatsapp && !whatsappNumber(settings.whatsapp) ? { color: 'var(--a-bad)' } : undefined}
          >
            {settings.whatsapp && !whatsappNumber(settings.whatsapp)
              ? 'Use the international format with country code, e.g. +20 100 000 0000.'
              : 'Shown as a wa.me link on Contact. Leave empty to hide.'}
          </p>
        </div>

        <div>
          <label className="a-label" htmlFor="profile-availability">Availability Status</label>
          <select
            id="profile-availability"
            value={settings.availability || 'available'}
            onChange={(e) => onChange({ ...settings, availability: e.target.value })}
          >
            <option value="available">Available for work</option>
            <option value="busy">Busy (Limited availability)</option>
            <option value="unavailable">Not available</option>
          </select>
        </div>

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Location"
          value={settings.location}
          valueAr={settings.location_ar}
          onChange={(value) => onChange({ ...settings, location: value })}
          onChangeAr={(value) => onChange({ ...settings, location_ar: value })}
          placeholder="Assiut, Egypt"
          placeholderAr="المدينة، الدولة"
        />

        {/* CV / Resume */}
        <div className="md:col-span-2 pt-6 border-t" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <h3 className="a-cond text-base">CV / Resume (PDF)</h3>
            {settings.cv_url && (
              <a
                href={settings.cv_url}
                target="_blank"
                rel="noopener noreferrer"
                className="a-place"
              >
                → OPEN CURRENT PDF ↗
              </a>
            )}
          </div>
          <div className="grid sm:grid-cols-[auto_minmax(0,1fr)] gap-4 items-center">
            <label className={`a-btn a-btn-secondary cursor-pointer a-upload-label ${uploadingCv ? 'opacity-50 pointer-events-none' : ''}`}>
              <Icon name="Upload" size={14} />
              <span>{uploadingCv ? 'Uploading…' : settings.cv_url ? 'Replace PDF' : 'Upload PDF'}</span>
              <input
                type="file"
                accept=".pdf"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  handleCvUpload(file);
                }}
                disabled={uploadingCv}
              />
            </label>
            <input
              type="url"
              value={settings.cv_url || ''}
              onChange={(e) => onChange({ ...settings, cv_url: e.target.value })}
              placeholder="Or paste CV URL (https://…/cv.pdf)"
            />
          </div>
          <p className="text-xs mt-2">PDF only, max 10MB.</p>
        </div>
      </div>
    </div>
  );
};

export default ProfileSettingsTab;
