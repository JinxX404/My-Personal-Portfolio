import React from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from 'i18n/I18nContext';
import { homeAbout } from 'lib/styleD.mjs';
import BidiText from './BidiText';

/** Short about copy on the home page, with a link to the full bio. */
const AboutExcerpt = ({ text, className = '', lang }) => {
  const { t, lp } = useI18n();
  const about = homeAbout(text);
  if (!about.text) return null;
  const classes = [className, about.more ? 'd-clamp' : ''].filter(Boolean).join(' ');
  return (
    <>
      <p className={classes}>{lang === 'ar' ? <BidiText text={about.text} /> : about.text}</p>
      {about.more && <Link className="d-read" to={lp('/about-story')}>{t('d.readMore')}</Link>}
    </>
  );
};

export default AboutExcerpt;
