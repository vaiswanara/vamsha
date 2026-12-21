import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Info, Home, UserCheck, Search, X } from 'lucide-react';
import Sidebar from '../components/Sidebar';
import SearchableSelect from '../components/SearchableSelect';
import { buildPersonOptions } from '../lib/personOptions.js';
import { useLanguage } from '../context/LanguageContext';
import { useSearchParams } from 'react-router-dom';


// Utility to calculate exact relationship tag based on language
const getRelationshipTag = (person, type, focusedPerson, isElder, t) => {
  if (type === 'father') return t('tree.relationships.father');
  if (type === 'mother') return t('tree.relationships.mother');
  if (type === 'spouse') return person.gender === 'Female' ? t('tree.relationships.spouse_female') : t('tree.relationships.spouse_male');
  if (type === 'child') return person.gender === 'Male' ? t('tree.relationships.child_male') : t('tree.relationships.child_female');
  if (type === 'sibling') {
    if (person.gender === 'Male') return isElder ? t('tree.relationships.brother_elder') : t('tree.relationships.brother_younger');
    return isElder ? t('tree.relationships.sister_elder') : t('tree.relationships.sister_younger');
  }
  return '';
};

const PersonIcon = ({ person, type, focusedPerson, isElder, onFocus, onInfo, isFocused }) => {
  const { t } = useLanguage();
  if (!person) return null;

  const iconSrc = person.photoUrl
    ? person.photoUrl
    : `${import.meta.env.BASE_URL}icons/${person.gender === 'Male' ? 'male_icon.png' : 'female_icon.png'}`;
  const displayName = `${person.isDeceased ? t('sidebar.late') + ' ' : ''}${person.surName ? person.surName.charAt(0).toUpperCase() + '.' : ''} ${person.firstName}`;
  const tag = getRelationshipTag(person, type, focusedPerson, isElder, t);

  // Dynamic classes
  const genderClass = person.gender === 'Male' ? 'gender-male' : 'gender-female';
  const focusClass = isFocused ? 'is-focused' : '';
  const deceasedClass = person.isDeceased ? 'is-deceased' : '';

  return (
    <div className={`person-wrapper ${focusClass}`}>
      <div className={`person-avatar-container ${genderClass} ${deceasedClass}`} onClick={() => onFocus(person.pid)}>
        <img src={iconSrc} alt={person.firstName} className="person-avatar" />
        <button
          className="info-badge"
          onClick={(e) => { e.stopPropagation(); onInfo(person); }}
          title="More Info"
        >
          <Info size={24} strokeWidth={2} />
        </button>
        {person.isDeceased && (
          <div
            className="deceased-diya-badge"
            title="Deceased"
            style={{
              position: 'absolute',
              bottom: '0px',
              left: '-5px',
              backgroundColor: 'white',
              borderRadius: '50%',
              width: '24px',
              height: '24px',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              fontSize: '0.9rem',
              boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
              pointerEvents: 'none'
            }}
          >
            🪔
          </div>
        )}
      </div>
      <div className="person-details">
        <div className="person-name">{displayName}</div>
        {!isFocused && tag && <div className="relation-tag">{tag}</div>}
      </div>
    </div>
  );
};

const VerticalConnector = () => (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '40px', justifyContent: 'center', margin: '0.25rem 0' }}>
    <div style={{ width: '2px', height: '100%', backgroundColor: 'var(--color-line, #D3BCA2)' }}></div>
  </div>
);

const TreeDisplay = ({ profiles: profilesProp, focusedPid, setFocusedPid, sidebarPerson, setSidebarPerson }) => {
  const profiles = profilesProp || []; // server data only; no bundled fallback
  const { t } = useLanguage();
  const treeRef = useRef(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingMode, setIsExportingMode] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  // Person ID in URL (?pid=PIDxxxx): refresh/share/back preserve the person.
  const focusPerson = (pid) => {
    if (!pid) return;
    setFocusedPid(pid);
    if (searchParams.get('pid') !== pid) setSearchParams({ pid });
  };
  useEffect(() => {
    const pid = searchParams.get('pid');
    if (pid && pid !== focusedPid && profiles.some(pr => pr.pid === pid)) {
      setFocusedPid(pid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, profiles]);

  const searchOptions = useMemo(() => {
    const latePrefix = t('sidebar.late');
    return buildPersonOptions(profiles).map(option => {
      const person = profiles.find(p => p.pid === option.value);
      if (!person || !person.isDeceased) return option;
      return { ...option, label: `${latePrefix} ${option.label}` };
    }).sort((a, b) => a.label.localeCompare(b.label));
  }, [profiles, t]);

  const handleExportPNG = async () => {
    if (!treeRef.current) return;
    setIsExporting(true);
    setIsExportingMode(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 150));
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(treeRef.current, {
        useCORS: true,
        scale: 3, // High resolution scale factor
        backgroundColor: '#ffffff',
        logging: false
      });
      const imgData = canvas.toDataURL('image/png', 1.0);
      const link = document.createElement('a');
      const person = profiles.find(p => p.pid === focusedPid);
      const personName = person ? person.firstName : 'focused';
      link.download = `vamsha_tree_${personName}.png`;
      link.href = imgData;
      link.click();
    } catch (err) {
      console.error(err);
      alert('Error exporting image: ' + err.message);
    } finally {
      setIsExporting(false);
      setIsExportingMode(false);
    }
  };

  const handlePrintPDF = () => {
    window.print();
  };

  // If profiles change externally and focusedPid no longer exists, reset to first
  useEffect(() => {
    if (focusedPid && !profiles.find(p => p.pid === focusedPid)) {
      setFocusedPid(profiles.length > 0 ? profiles[0].pid : null);
    }
  }, [profiles]);

  const treeData = useMemo(() => {
    if (!focusedPid) return null;

    const person = profiles.find(p => p.pid === focusedPid);
    if (!person) return null;

    const father = profiles.find(p => p.pid === person.fatherId);
    const mother = profiles.find(p => p.pid === person.motherId);
    const parents = [father, mother].filter(Boolean);

    const spouses = (person.spouseIds || [])
      .map(id => profiles.find(p => p.pid === id))
      .filter(Boolean);
    const sortPeople = (a, b) => {
      const orderA = a.displayOrder || 0;
      const orderB = b.displayOrder || 0;
      if (orderA !== orderB) return orderA - orderB;

      // Secondary fallback: DOB (older first)
      if (a.dob && b.dob) {
        return a.dob.localeCompare(b.dob);
      }
      if (a.dob) return -1;
      if (b.dob) return 1;

      // Stable fallback: PID
      return a.pid.localeCompare(b.pid);
    };

    const children = profiles.filter(p => p.fatherId === focusedPid || p.motherId === focusedPid)
      .sort(sortPeople);

    let elderSiblings = [];
    let youngerSiblings = [];
    if (person.fatherId || person.motherId) {
      const allSiblingsAndSelf = profiles.filter(p => {
        if (person.fatherId && p.fatherId === person.fatherId) return true;
        if (person.motherId && p.motherId === person.motherId) return true;
        return false;
      }).sort(sortPeople);

      const selfIdx = allSiblingsAndSelf.findIndex(p => p.pid === focusedPid);
      if (selfIdx >= 0) {
        elderSiblings = allSiblingsAndSelf.slice(0, selfIdx);
        youngerSiblings = allSiblingsAndSelf.slice(selfIdx + 1);
      }
    }

    return { person, parents, spouses, children, elderSiblings, youngerSiblings };
  }, [focusedPid, profiles]);

  const getSectionLabel = (sectionKey) => {
    if (!treeData || !treeData.person) return '';
    const name = treeData.person.firstName;
    const lang = localStorage.getItem('vamsha_lang') || 'en';

    if (sectionKey === 'siblings') {
      const hasSiblings = treeData.elderSiblings.length > 0 || treeData.youngerSiblings.length > 0;
      if (!hasSiblings) {
        if (lang === 'te') {
          return `${name} గారు`;
        } else if (lang === 'kn') {
          return `${name} ಅವರು`;
        } else {
          return name;
        }
      }
    }

    const labelText = t(`tree.${sectionKey}`);
    
    if (lang === 'te') {
      return `${name} గారి ${labelText}`;
    } else if (lang === 'kn') {
      return `${name} ಅವರ ${labelText}`;
    } else {
      return `${name}'s ${labelText}`;
    }
  };

  const getSpouseSectionLabel = (sp) => {
    if (!treeData || !treeData.person || !sp) return '';
    const name = treeData.person.firstName;
    const lang = localStorage.getItem('vamsha_lang') || 'en';
    const labelText = t('tree.spouse');
    return lang === 'te' ? `${name} గారి ${labelText} (${sp.firstName})` :
           lang === 'kn' ? `${name} ಅವರ ${labelText} (${sp.firstName})` :
                           `${name}'s ${labelText} (${sp.firstName})`;
  };

  const getChildrenSectionLabel = (sp) => {
    if (!treeData || !treeData.person) return '';
    const name = treeData.person.firstName;
    const lang = localStorage.getItem('vamsha_lang') || 'en';
    if (!sp) {
      const labelText = t('tree.children');
      return lang === 'te' ? `${name} గారి ${labelText}` :
             lang === 'kn' ? `${name} ಅವರ ${labelText}` :
                             `${name}'s ${labelText}`;
    }
    const spouseName = sp.firstName;
    if (lang === 'te') {
      return `${name} & ${spouseName} గారి సంతానం`;
    } else if (lang === 'kn') {
      return `${name} ಮತ್ತು ${spouseName} ಅವರ ಮಕ್ಕಳು`;
    } else {
      return `${name} & ${spouseName}'s Children`;
    }
  };

  const spouseGroups = useMemo(() => {
    if (!treeData) return [];
    return treeData.spouses.map(sp => {
      const spouseChildren = treeData.children.filter(c => 
        c.fatherId === sp.pid || c.motherId === sp.pid
      );
      return {
        spouse: sp,
        children: spouseChildren
      };
    });
  }, [treeData]);

  const remainingChildren = useMemo(() => {
    if (!treeData) return [];
    const mappedChildrenPids = new Set(spouseGroups.flatMap(g => g.children.map(c => c.pid)));
    return treeData.children.filter(c => !mappedChildrenPids.has(c.pid));
  }, [treeData, spouseGroups]);

  const hasSectionAboveSpouse = useMemo(() => {
    if (!treeData) return false;
    const hasParents = treeData.parents.length > 0;
    const hasSiblings = treeData.elderSiblings.length > 0 || treeData.youngerSiblings.length > 0;
    const hasSpouses = treeData.spouses.length > 0;
    return hasParents || (hasSiblings || !hasSpouses);
  }, [treeData]);

  if (!treeData) return <div className="tree-container">{t('tree.no_data')}</div>;

  return (
    <div style={{ position: 'relative' }}>
      
      {/* Printable CSS override */}
      <style>{`
        @media print {
          /* Hide non-tree elements completely */
          header, .app-header, .mobile-bottom-nav, .tree-export-bar, .info-badge, .deceased-diya-badge, .tree-search-container {
            display: none !important;
          }
          body {
            background-color: white !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .tree-layout-wrapper {
            box-shadow: none !important;
            border: none !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .tree-card, .spouse-children-card {
            background: transparent !important;
            box-shadow: none !important;
            border: none !important;
            padding: 0 !important;
          }
          .tree-print-title {
            display: block !important;
          }
        }

        /* Image Export Overrides */
        .is-exporting-view {
          background-color: #ffffff !important;
          box-shadow: none !important;
          border: none !important;
        }
        .is-exporting-view .tree-card,
        .is-exporting-view .spouse-children-card {
          background: transparent !important;
          box-shadow: none !important;
          border: none !important;
          padding: 0 !important;
        }
        .is-exporting-view .info-badge {
          display: none !important;
        }
        .is-exporting-view .tree-print-title {
          display: block !important;
        }
      `}</style>

      {/* Floating/Responsive Search Container */}
      <div 
        className="tree-search-container" 
        style={!showSearch ? {
          position: 'absolute',
          top: '0px',
          right: '0px',
          zIndex: 100,
          display: 'flex',
          alignItems: 'center',
          boxSizing: 'border-box'
        } : {
          display: 'flex',
          alignItems: 'center',
          width: '100%',
          paddingTop: '5px', // sits below safe area
          marginBottom: '5px', // half-line gap to the card section
          boxSizing: 'border-box'
        }}
      >
        {!showSearch ? (
          <button
            onClick={() => setShowSearch(true)}
            style={{
              background: '#79665B',
              border: 'none',
              color: '#ffffff',
              borderRadius: '50%',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(121, 102, 91, 0.3)',
              transition: 'all 0.25s ease',
              padding: '0px'
            }}
            onMouseEnter={(e) => { 
              e.currentTarget.style.transform = 'scale(1.1)'; 
              e.currentTarget.style.boxShadow = '0 4px 10px rgba(121, 102, 91, 0.45)';
            }}
            onMouseLeave={(e) => { 
              e.currentTarget.style.transform = 'scale(1.0)'; 
              e.currentTarget.style.boxShadow = '0 2px 6px rgba(121, 102, 91, 0.3)';
            }}
            title="Search Family Member"
          >
            <Search size={16} />
          </button>
        ) : (
          <div style={{ 
            display: 'flex', 
            alignItems: 'center', 
            gap: '10px', 
            background: 'white', 
            padding: '6px 14px', 
            borderRadius: '8px', 
            border: '1.5px solid var(--color-sandalwood, #EADDCA)', 
            boxShadow: '0 4px 12px rgba(0,0,0,0.06)',
            width: '100%',
            boxSizing: 'border-box'
          }}>
            <Search size={20} style={{ color: 'var(--color-maroon, #63131D)', flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <SearchableSelect
                options={searchOptions}
                value={focusedPid}
                onChange={(e) => {
                  focusPerson(e.target.value);
                }}
                placeholder={t('tree.search_placeholder')}
                style={{ width: '100%' }}
              />
            </div>
            <button
              onClick={() => setShowSearch(false)}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: '#888',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '4px',
                flexShrink: 0,
                transition: 'color 0.2s'
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = '#333'; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = '#888'; }}
            >
              <X size={22} />
            </button>
          </div>
        )}
      </div>

      <div className={`tree-layout-wrapper ${isExportingMode ? 'is-exporting-view' : ''}`} ref={treeRef}>

        {/* Dynamic Title for Print/Export */}
        <div 
          className="tree-print-title" 
          style={{
            display: 'none',
            textAlign: 'center',
            marginBottom: '2rem',
            borderBottom: '2.5px solid var(--color-maroon, #63131D)',
            paddingBottom: '1rem'
          }}
        >
          <h1 style={{ color: 'var(--color-maroon, #63131D)', margin: 0, fontSize: '2.4rem', fontFamily: 'serif', fontWeight: 'bold' }}>
            {treeData.person ? `${treeData.person.firstName}'s Family Tree` : 'Family Tree'}
          </h1>
          <p style={{ color: '#666', margin: '6px 0 0', fontSize: '1.05rem', fontStyle: 'italic', fontWeight: 600 }}>
            Vamsha Family Tree Directory
          </p>
        </div>

        {/* Parents Section */}
        {treeData.parents.length > 0 && (
          <div className="tree-card">
            <div style={{ display: 'flex', justifyContent: 'center', margin: '0.5rem 0 1.25rem 0' }}>
              <span style={{ color: '#C08375', fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {getSectionLabel('parents')}
              </span>
            </div>
            <div className="card-content row-flex">
              {treeData.parents.map(p => (
                <PersonIcon
                  key={p.pid}
                  person={p}
                  type={p.gender === 'Male' ? 'father' : 'mother'}
                  focusedPerson={treeData.person}
                  onFocus={focusPerson}
                  onInfo={setSidebarPerson}
                />
              ))}
            </div>
          </div>
        )}

        {/* Siblings & Focused Node Section */}
        {((treeData.elderSiblings.length > 0 || treeData.youngerSiblings.length > 0) || 
          treeData.spouses.length === 0) && (
          <>
            {treeData.parents.length > 0 && <VerticalConnector />}
            <div className="tree-card">
              <div style={{ display: 'flex', justifyContent: 'center', margin: '0.5rem 0 1.25rem 0' }}>
                <span style={{ color: '#C08375', fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {getSectionLabel('siblings')}
                </span>
              </div>
              <div className="card-content row-flex wrap">
                {/* Elder Siblings */}
                {treeData.elderSiblings.map(s => (
                  <PersonIcon key={s.pid} person={s} type="sibling" isElder={true} focusedPerson={treeData.person} onFocus={focusPerson} onInfo={setSidebarPerson} />
                ))}

                {/* Focused Person */}
                <PersonIcon person={treeData.person} isFocused={true} focusedPerson={treeData.person} onFocus={focusPerson} onInfo={setSidebarPerson} />

                {/* Younger Siblings */}
                {treeData.youngerSiblings.map(s => (
                  <PersonIcon key={s.pid} person={s} type="sibling" isElder={false} focusedPerson={treeData.person} onFocus={focusPerson} onInfo={setSidebarPerson} />
                ))}
              </div>
            </div>
          </>
        )}

        {/* Spouse & Children Groups (Split by Spouse) */}
        {spouseGroups.map(({ spouse, children: spouseChildren }, index) => (
          <React.Fragment key={spouse.pid}>
            {/* Spouse Card */}
            {(index > 0 || hasSectionAboveSpouse) && <VerticalConnector />}
            <div className="tree-card">
              <div style={{ display: 'flex', justifyContent: 'center', margin: '0.5rem 0 1.25rem 0' }}>
                <span style={{ color: '#C08375', fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {getSpouseSectionLabel(spouse)}
                </span>
              </div>
              <div className="card-content row-flex" style={{ flexWrap: 'nowrap', gap: '0.25rem', justifyContent: 'center' }}>
                {/* Selected Person Profile */}
                <PersonIcon person={treeData.person} isFocused={true} focusedPerson={treeData.person} onFocus={focusPerson} onInfo={setSidebarPerson} />
                
                {/* Spouse Profile */}
                <PersonIcon key={spouse.pid} person={spouse} type="spouse" focusedPerson={treeData.person} onFocus={focusPerson} onInfo={setSidebarPerson} />
              </div>
            </div>

            {/* Children Card for this union */}
            {spouseChildren.length > 0 && (
              <React.Fragment key={`children-${spouse.pid}`}>
                <VerticalConnector />
                <div className="tree-card spouse-children-card">
                  <div style={{ display: 'flex', justifyContent: 'center', margin: '0.5rem 0 1.25rem 0' }}>
                    <span style={{ color: '#C08375', fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      {getChildrenSectionLabel(spouse)}
                    </span>
                  </div>
                  <div className="children-section row-flex wrap">
                    {spouseChildren.map(c => (
                      <PersonIcon key={c.pid} person={c} type="child" focusedPerson={treeData.person} onFocus={focusPerson} onInfo={setSidebarPerson} />
                    ))}
                  </div>
                </div>
              </React.Fragment>
            )}
          </React.Fragment>
        ))}

        {/* Remaining Children (without mapped spouses) */}
        {remainingChildren.length > 0 && (
          <React.Fragment key="remaining-children">
            <VerticalConnector />
            <div className="tree-card spouse-children-card">
              <div style={{ display: 'flex', justifyContent: 'center', margin: '0.5rem 0 1.25rem 0' }}>
                <span style={{ color: '#C08375', fontSize: '0.85rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {getChildrenSectionLabel(null)}
                </span>
              </div>
              <div className="children-section row-flex wrap">
                {remainingChildren.map(c => (
                  <PersonIcon key={c.pid} person={c} type="child" focusedPerson={treeData.person} onFocus={focusPerson} onInfo={setSidebarPerson} />
                ))}
              </div>
            </div>
          </React.Fragment>
        )}

      </div>

      {/* Export Action Bar at the bottom */}
      <div className="tree-export-bar" style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '0.75rem 1rem',
        backgroundColor: '#FCFAF7',
        border: '1.5px solid var(--color-sandalwood)',
        borderRadius: '12px',
        marginTop: '1.5rem',
        gap: '12px',
        flexWrap: 'wrap'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '0.9rem', color: 'var(--color-maroon)', fontWeight: 'bold' }}>
            🌳 {t('tree.export_title')}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button 
            onClick={handleExportPNG}
            disabled={isExporting}
            style={{
              padding: '0.5rem 1.25rem',
              backgroundColor: 'var(--color-maroon)',
              color: 'var(--color-gold)',
              border: 'none',
              borderRadius: '8px',
              cursor: isExporting ? 'not-allowed' : 'pointer',
              fontWeight: '700',
              fontSize: '0.85rem',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s',
              opacity: isExporting ? 0.7 : 1
            }}
          >
            🖼️ {isExporting ? t('tree.exporting') : t('tree.export_png')}
          </button>
          <button 
            onClick={handlePrintPDF}
            style={{
              padding: '0.5rem 1.25rem',
              backgroundColor: 'var(--color-maroon)',
              color: 'var(--color-gold)',
              border: 'none',
              borderRadius: '8px',
              cursor: 'pointer',
              fontWeight: '700',
              fontSize: '0.85rem',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s'
            }}
          >
            📄 {t('tree.export_pdf')}
          </button>
        </div>
      </div>

      <Sidebar
        person={sidebarPerson}
        profiles={profiles}
        onClose={() => setSidebarPerson(null)}
        onSelectPerson={(p) => {
          setSidebarPerson(p);
          focusPerson(p.pid);
        }}
      />
    </div>
  );
};


export default TreeDisplay;
