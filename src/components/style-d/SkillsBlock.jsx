import React, { useMemo } from 'react';
import { useSkills } from 'context/SkillsContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useI18n } from 'i18n/I18nContext';
import { normalizeTechName, resolveStack, stackCaption } from 'lib/styleD.mjs';
import StackMap from './StackMap';

export const SkillTicker = () => {
  const { skillCategories } = useSkills();
  const names = useMemo(() => {
    const out = [];
    Object.values(skillCategories || {}).forEach((category) => {
      (category.skills || []).forEach((skill) => {
        const name = normalizeTechName(skill.name || '');
        if (name) out.push(name);
      });
    });
    return out;
  }, [skillCategories]);
  const row = names.length < 2 ? null : names.flatMap((name, index) => [
    <span key={`${name}-${index}`}><bdi>{name}</bdi></span>,
    <span key={`sep-${index}`}><b>/</b></span>,
  ]);
  return (
    <div className="d-ticker" aria-hidden="true">
      {row && <div className="d-tk">{row}{row}</div>}
    </div>
  );
};

const SkillsBlock = ({ num = '05' }) => {
  const { skillCategories, error, loading, reloadSkills } = useSkills();
  const { siteSettings } = usePortfolioSettings();
  const { t, lang } = useI18n();
  const stack = useMemo(
    () => resolveStack(siteSettings?.stack_map, skillCategories),
    [siteSettings, skillCategories],
  );
  const caption = stackCaption(stack, lang, t('d.stackCaption'));
  const columns = Object.values(skillCategories || {}).filter((category) => (category.skills || []).length);

  return (
    <section className="d-sec" id="skills">
      <div className="d-sh">
        <h2 className="cond"><span className="num">{num}</span>{t('d.skills')}</h2>
      </div>
      {columns.length === 0 && stack.nodes.length === 0 && (loading || error) && (
        <>
          <div className="d-skeleton" aria-hidden="true"><span /><span /><span /></div>
          {error && !loading && (
            <button type="button" className="d-retry" onClick={() => reloadSkills()}>
              {t('loadError.retry')}
            </button>
          )}
        </>
      )}
      <StackMap nodes={stack.nodes} edges={stack.edges} label={t('d.stackLabel')} />
      {stack.nodes.length > 0 && <div className="d-cap cap mono">{caption}</div>}
      {columns.length > 0 && (
        <div className="d-skl">
          {columns.map((category) => (
            <div key={category.id || category.key}>
              <span className="mono">{category.title}</span>
              <ul>
                {(category.skills || []).map((skill) => (
                  <li key={skill.id || skill.name}><bdi>{normalizeTechName(skill.name || '')}</bdi></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default SkillsBlock;
