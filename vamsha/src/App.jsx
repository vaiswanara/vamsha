import React, { useState, useEffect, useMemo, useCallback, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
const TreeDisplay = lazy(() => import('./pages/TreeDisplay'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const Birthdays = lazy(() => import('./pages/Birthdays'));
import HomePage from './pages/Home';
const Reports = lazy(() => import('./pages/Reports'));
const UserSettings = lazy(() => import('./pages/UserSettings'));
const Memories = lazy(() => import('./pages/Memories'));
const Timeline = lazy(() => import('./pages/Timeline'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
import AdminGate from './components/AdminGate';
import { fetchProfiles, isAdminSession, clearSession, getSessionToken, getSessionRole, loginWithPassword } from './lib/api';
import { Home as HomeIcon, Settings, GitBranch, Cake, RefreshCw, BarChart2, BookOpen, Calendar, Menu as MenuIcon, LogIn, LogOut, FileText, Download, UserPlus, RotateCw } from 'lucide-react';
import { useLanguage } from './context/LanguageContext';
import DecryptionGate from './components/DecryptionGate';
const CloudinaryUpload = lazy(() => import('./components/CloudinaryUpload'));
const MemberSubmission = lazy(() => import('./pages/MemberSubmission'));
import { decryptData } from './lib/crypto';
import { getReachableProfiles } from './lib/relationshipEngine';
function getFirstValidPid(profilesArray) {
  if (!Array.isArray(profilesArray) || profilesArray.length === 0) return null;
  const valid = profilesArray.find(p => p.firstName && p.firstName.toLowerCase() !== 'unknown');
  return valid ? valid.pid : profilesArray[0].pid;
}


function AuthMenuButton({ mobile = false }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pwd, setPwd] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const loggedIn = !!getSessionToken();
  const role = getSessionRole();
  const roleLabel = role ? role.charAt(0).toUpperCase() + role.slice(1) : '';
  const handleLogout = () => {
    localStorage.removeItem('vamsha_active_branch_id');
    localStorage.removeItem('vamsha_active_branch_root_pid');
    clearSession();
    window.location.reload();
  };
  const handleLogin = async (e) => {
    e.preventDefault();
    if (!pwd.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const session = await loginWithPassword(pwd.trim());
      setPwd(''); setOpen(false);
      if (session.role === 'admin') {
        navigate('/admin');
        setTimeout(() => window.location.reload(), 50);
      } else {
        window.location.reload();
      }
    } catch (err) {
      setError('Wrong password. Please try again.');
      setPwd('');
    } finally { setBusy(false); }
  };
  const modal = open && (
    <div onClick={() => setOpen(false)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.45)', zIndex:100000, display:'flex', alignItems:'center', justifyContent:'center', padding:'1rem' }}>
      <form onSubmit={handleLogin} onClick={(e)=>e.stopPropagation()} style={{ background:'#fff', borderRadius:'14px', padding:'1.4rem', width:'100%', maxWidth:'340px', boxShadow:'0 12px 40px rgba(0,0,0,0.25)', textAlign:'center' }}>
        <h3 style={{ margin:'0 0 0.4rem', color:'var(--color-maroon, #63131D)' }}>Login</h3>
        <p style={{ margin:'0 0 1rem', fontSize:'0.88rem', color:'#666' }}>Family password reveals full details. Admin password opens the Admin page.</p>
        <input type="password" autoFocus value={pwd} onChange={(e)=>{setPwd(e.target.value);setError('');}} placeholder="Password" disabled={busy}
          style={{ width:'100%', boxSizing:'border-box', padding:'0.65rem 0.8rem', borderRadius:'8px', border:'1px solid #D8C9A3', fontSize:'1rem', marginBottom:'0.7rem' }} />
        {error && <p style={{ color:'#c0392b', fontSize:'0.88rem', margin:'0 0 0.7rem' }}>⚠️ {error}</p>}
        <button type="submit" disabled={!pwd.trim()||busy} style={{ width:'100%', padding:'0.65rem', borderRadius:'8px', border:'none', background:'linear-gradient(135deg, var(--color-maroon, #63131D), #9C2A35)', color:'#fff', fontWeight:700, cursor:pwd.trim()&&!busy?'pointer':'not-allowed' }}>{busy?'Logging in…':'Login'}</button>
        <button type="button" onClick={()=>setOpen(false)} style={{ width:'100%', marginTop:'0.5rem', padding:'0.55rem', borderRadius:'8px', border:'1px solid #ddd', background:'#fff', cursor:'pointer' }}>Cancel</button>
      </form>
    </div>
  );
  if (mobile) {
    return (<>
      <button className="nav-item-btn" onClick={loggedIn ? handleLogout : () => setOpen(true)}>
        {loggedIn ? <LogOut size={23} /> : <LogIn size={23} />}
        <span>{loggedIn ? `Logout${roleLabel ? ' ('+roleLabel+')' : ''}` : 'Login'}</span>
      </button>{modal}</>);
  }
  return (<>
    {loggedIn && <span style={{ alignSelf:'center', fontSize:'0.85rem', opacity:0.9 }}>{roleLabel}</span>}
    <button onClick={loggedIn ? handleLogout : () => setOpen(true)} style={{ alignSelf:'center', display:'inline-flex', alignItems:'center', gap:'0.35rem', padding:'0.45rem 0.95rem', borderRadius:'999px', border:'1.5px solid var(--color-gold, #D3BCA2)', background:'transparent', color:'inherit', fontWeight:700, cursor:'pointer', fontSize:'0.9rem' }}>
      {loggedIn ? <LogOut size={16} /> : <LogIn size={16} />}{loggedIn ? 'Logout' : 'Login'}
    </button>{modal}</>);
}

function Navigation({ profiles, setFocusedPid, setSidebarPerson, isAdmin }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const title = t('home.title');

  const handleTreeClick = (e) => {
    e.preventDefault();
    const savedHomePid = localStorage.getItem('vamsha_home_pid');
    const targetPid = (savedHomePid && profiles.some(p => p.pid === savedHomePid))
      ? savedHomePid
      : getFirstValidPid(profiles);
    if (targetPid) {
      setFocusedPid(targetPid);
    }
    setSidebarPerson(null);
    if (location.pathname !== '/tree') {
      navigate('/tree');
    }
  };

  // Hide top header on mobile screens for all pages
  const headerClass = 'app-header app-header-hidden-mobile';

  const logoUrl = `${import.meta.env.BASE_URL}icons/logo.svg`;

  return (
    <header className={headerClass}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.6rem', marginBottom: '0.4rem' }}>
        <img 
          src={logoUrl} 
          alt="Vamsha Logo" 
          className="brand-logo" style={{ width: '34px', height: '34px' }} 
        />
        <h1 style={{ margin: 0, lineHeight: 1 }}>{title}</h1>
      </div>
      <nav className="nav-links">
        <Link to="/" className={location.pathname === '/' || location.pathname === import.meta.env.BASE_URL ? 'active' : ''}>{t('nav.home')}</Link>
        <a href="/tree" onClick={handleTreeClick} className={location.pathname === '/tree' && !location.pathname.includes('/admin') && !location.pathname.includes('/birthdays') && !location.pathname.includes('/reports') && !location.pathname.includes('/dashboard') ? 'active' : ''}>{t('nav.tree')}</a>
        <Link to="/birthdays" className={location.pathname.includes('/birthdays') ? 'active' : ''}>{t('nav.birthdays')}</Link>
        <Link to="/dashboard" className={location.pathname.includes('/dashboard') ? 'active' : ''}>{t('nav.dashboard')}</Link>
        <Link to="/reports" className={location.pathname.includes('/reports') ? 'active' : ''}>{t('nav.reports')}</Link>
        <Link to="/memories" className={location.pathname.includes('/memories') ? 'active' : ''}>{t('nav.memories')}</Link>
        <Link to="/timeline" className={location.pathname.includes('/timeline') ? 'active' : ''}>{t('nav.timeline')}</Link>
        <Link to="/settings" className={location.pathname.includes('/settings') ? 'active' : ''}>{t('nav.settings')}</Link>
        {isAdmin && (
          <Link to="/admin" className={location.pathname.includes('/admin') ? 'active' : ''}>Admin</Link>
        )}
        <AuthMenuButton />
      </nav>
    </header>
  );
}

function MobileBottomNav({ profiles, focusedPid, setFocusedPid, sidebarPerson, setSidebarPerson }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();
  const [moreOpen, setMoreOpen] = useState(false);

  const go = (path) => {
    setSidebarPerson(null);
    setMoreOpen(false);
    if (location.pathname !== path) navigate(path);
  };

  const handleRootTreeClick = () => {
    const savedHomePid = localStorage.getItem('vamsha_home_pid');
    const targetPid = (savedHomePid && profiles.some(p => p.pid === savedHomePid))
      ? savedHomePid
      : getFirstValidPid(profiles);
    if (targetPid) setFocusedPid(targetPid);
    go('/tree');
  };

  const handleHardRefresh = () => {
    const promises = [];
    if ('caches' in window) {
      promises.push(caches.keys().then((names) => Promise.all(names.map(name => caches.delete(name)))));
    }
    if ('serviceWorker' in navigator) {
      promises.push(navigator.serviceWorker.getRegistrations().then((registrations) =>
        Promise.all(registrations.map(registration => registration.unregister()))));
    }
    Promise.all(promises).finally(() => {
      window.location.href = window.location.origin + import.meta.env.BASE_URL;
    });
  };

  const moreItems = [
    { path: '/birthdays', label: t('nav.birthdays'), icon: Cake },
    { path: '/reports', label: t('nav.reports'), icon: FileText },
    { path: '/memories', label: t('nav.memories'), icon: BookOpen },
    { path: '/timeline', label: t('nav.timeline'), icon: Calendar },
    { path: '/submit-details', label: 'Join/Update', icon: UserPlus },
    { path: '/settings', label: t('nav.settings'), icon: Settings },
    { path: '/settings', label: t('nav.install'), icon: Download, install: true },
    { path: '/refresh', label: t('nav.refresh'), icon: RotateCw, refresh: true },
  ];
  const moreActive = moreOpen || moreItems.some(item => !item.install && !item.refresh && location.pathname.includes(item.path));

  const handleMoreItem = (item) => {
    if (item.refresh) { setMoreOpen(false); handleHardRefresh(); return; }
    setSidebarPerson(null);
    setMoreOpen(false);
    if (item.install) navigate('/settings', { state: { scrollToInstall: true } });
    else if (location.pathname !== item.path) navigate(item.path);
  };

  return (
    <>
      {moreOpen && (
        <div onClick={() => setMoreOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1009 }}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('nav.more')}
            style={{ position: 'absolute', left: 0, right: 0, bottom: 'calc(83px + env(safe-area-inset-bottom, 0px))', background: '#fff', borderTopLeftRadius: '16px', borderTopRightRadius: '16px', padding: '1rem', boxSizing: 'border-box', maxWidth: '100%', maxHeight: 'calc(100dvh - 83px - env(safe-area-inset-bottom, 0px) - 24px)', overflowY: 'auto' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.5rem' }}>
              {moreItems.map(item => {
                const IconComp = item.icon;
                return (
                  <button key={item.label} onClick={() => handleMoreItem(item)}
                    style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.4rem', background: 'none', border: 'none', cursor: 'pointer', padding: '0.7rem 0.2rem', borderRadius: '12px', fontFamily: 'inherit', color: '#333', minWidth: 0 }}>
                    <IconComp size={24} style={{ color: 'var(--color-maroon, #63131D)' }} />
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, textAlign: 'center', lineHeight: 1.2, overflowWrap: 'anywhere' }}>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <div className="mobile-bottom-nav">
        <button className={`nav-item-btn ${location.pathname === '/' ? 'active' : ''}`} onClick={() => go('/')}>
          <HomeIcon size={23} />
          <span>{t('nav.home')}</span>
        </button>
        <button className={`nav-item-btn ${location.pathname === '/tree' ? 'active' : ''}`} onClick={handleRootTreeClick}>
          <GitBranch size={23} />
          <span>{t('nav.tree')}</span>
        </button>
        <button className={`nav-item-btn ${location.pathname.includes('/dashboard') ? 'active' : ''}`} onClick={() => go('/dashboard')}>
          <BarChart2 size={23} />
          <span>{t('nav.dashboard')}</span>
        </button>
        <button className={`nav-item-btn ${moreActive ? 'active' : ''}`} onClick={() => setMoreOpen(open => !open)} aria-expanded={moreOpen}>
          <MenuIcon size={23} />
          <span>{t('nav.more')}</span>
        </button>
        <AuthMenuButton mobile />
      </div>
    </>
  );
}


function SplashScreen() {
  const logoUrl = `${import.meta.env.BASE_URL}icons/logo.svg`;
  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      zIndex: 99999,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: '#ffffff'
    }}>
      <img
        src={logoUrl}
        alt="Vamsha Logo"
        style={{
          width: '182px',
          height: '182px',
          borderRadius: '50%',
          display: 'block'
        }}
      />
    </div>
  );
}

// Helper to enrich female profiles with maiden names and married surnames, and resolve Gotram inheritance dynamically
function enrichProfiles(rawProfiles) {
  // Memoized lookup for birth gotram to handle multi-generational inheritance safely & efficiently
  const resolvedBirthGotramMap = {};

  // BFS search to find any explicitly defined gotram in the connected patrilineal component (upward to father, downward to children)
  const getBirthGotram = (startPid) => {
    if (!startPid) return '';
    if (resolvedBirthGotramMap[startPid] !== undefined) {
      return resolvedBirthGotramMap[startPid];
    }

    const queue = [startPid];
    const visited = new Set([startPid]);
    let foundGotram = '';

    while (queue.length > 0) {
      const currPid = queue.shift();
      const curr = rawProfiles.find(x => x.pid === currPid);
      if (!curr) continue;

      if (curr.gotram) {
        foundGotram = curr.gotram;
        break;
      }

      // 1. Traverse upward (father)
      if (curr.fatherId && !visited.has(curr.fatherId)) {
        visited.add(curr.fatherId);
        queue.push(curr.fatherId);
      }

      // 2. Traverse downward (children who share father's birth gotram)
      const children = rawProfiles.filter(c => c.fatherId === currPid);
      for (const child of children) {
        if (!visited.has(child.pid)) {
          visited.add(child.pid);
          queue.push(child.pid);
        }
      }
    }

    // Cache the resolved gotram for all members visited in this component
    visited.forEach(pid => {
      resolvedBirthGotramMap[pid] = foundGotram;
    });

    return foundGotram;
  };

  return rawProfiles.map(p => {
    const birthGotram = getBirthGotram(p.pid);

    if (p.gender === 'Female') {
      const husband = rawProfiles.find(h => p.spouseIds && p.spouseIds.includes(h.pid) && h.gender === 'Male');
      const father = p.fatherId ? rawProfiles.find(f => f.pid === p.fatherId) : null;
      
      let updatedSurName = p.surName;
      let updatedMaidenName = p.maidenName || '';
      let updatedGotram = birthGotram;
      let updatedMaidenGotram = '';

      if (husband) {
        // Married: surname becomes husband's surname
        updatedSurName = husband.surName;
        // Gotram becomes husband's birth gotram
        updatedGotram = getBirthGotram(husband.pid);
        // Maiden gotram becomes her own birth gotram (father's gotram)
        updatedMaidenGotram = birthGotram;
        
        // Maiden name is father's surname or her original surname
        if (father) {
          updatedMaidenName = father.surName;
        } else if (!p.maidenName && p.surName && p.surName !== husband.surName) {
          updatedMaidenName = p.surName;
        }
      } else if (father) {
        // Unmarried: surname becomes father's surname
        updatedSurName = father.surName;
      }

      return {
        ...p,
        surName: updatedSurName,
        maidenName: updatedMaidenName || undefined,
        gotram: updatedGotram || undefined,
        maidenGotram: updatedMaidenGotram || undefined
      };
    } else {
      // Male member: gotram inherits from father/son/descendant or is explicitly defined
      return {
        ...p,
        gotram: birthGotram || undefined
      };
    }
  });
}

function App() {
  const [activeBranchId, setActiveBranchId] = useState(() => {
    return localStorage.getItem('vamsha_active_branch_id') || null;
  });
  const [activeBranchRootPid, setActiveBranchRootPid] = useState(() => {
    return localStorage.getItem('vamsha_active_branch_root_pid') || null;
  });
  const [rawResponse, setRawResponse] = useState(null);
  const [isAdmin, setIsAdmin] = useState(() => isAdminSession());

  const [profiles, setProfiles] = useState([]);
  const [savedProfilesBaseline, setSavedProfilesBaseline] = useState(null);
  const [loading, setLoading] = useState(true);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [localDraftConflict, setLocalDraftConflict] = useState(null);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);


  const [loadError, setLoadError] = useState(null);
  const [showSplash, setShowSplash] = useState(true);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Check if remote data has updated and sync silently if there are no local drafts
  const checkForUpdates = useCallback(async () => {
    try {
      let latestData = await fetchProfiles();
      if (latestData && latestData.encrypted === true) {
        // Password is never stored, so background sync cannot decrypt.
        // The lock screen handles decryption with the entered password.
        return;
      }
      // Compare with the original server data baseline to ignore local drafts
      const compareBaseline = savedProfilesBaseline || profiles;
      if (JSON.stringify(latestData) !== JSON.stringify(compareBaseline)) {
        const hasUnsaved = JSON.stringify(profiles) !== JSON.stringify(compareBaseline);
        if (!hasUnsaved) {
          // No unsaved local changes, sync automatically in background!
          setProfiles(latestData);
          setSavedProfilesBaseline(latestData);
          if (!latestData.masked) localStorage.setItem('vamsha_local_profiles', JSON.stringify(latestData));
          setUpdateAvailable(false);
          console.log('Background sync complete: Loaded fresh profiles from server.');
        } else {
          // Local changes exist, show sync action button to let user decide
          setUpdateAvailable(true);
        }
      } else {
        setUpdateAvailable(false);
      }
    } catch (e) {
      console.warn('Failed to check for updates:', e);
    }
  }, [profiles, savedProfilesBaseline]);

  // Visibility/tab focus change and network status change listener
  useEffect(() => {
    const handleSyncCheck = () => {
      if (document.visibilityState === 'visible' || navigator.onLine) {
        checkForUpdates();
      }
    };
    document.addEventListener('visibilitychange', handleSyncCheck);
    window.addEventListener('online', handleSyncCheck);

    return () => {
      document.removeEventListener('visibilitychange', handleSyncCheck);
      window.removeEventListener('online', handleSyncCheck);
    };
  }, [checkForUpdates]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      let data = await fetchProfiles();
      if (data && data.encrypted === true) {
        throw new Error('Database is encrypted. Please unlock again to decrypt.');
      }
      setProfiles(data);
      setSavedProfilesBaseline(data);
      setUpdateAvailable(false);
      setLocalDraftConflict(null);
      if (!data.masked) localStorage.setItem('vamsha_local_profiles', JSON.stringify(data));
      setLoadError(null);
    } catch (err) {
      console.warn('Could not sync remote profiles:', err.message);
      setLoadError(err.message);
    } finally {
      setSyncing(false);
    }
  };

  const enrichedProfiles = useMemo(() => {
    return enrichProfiles(profiles);
  }, [profiles]);

  const visibleProfiles = useMemo(() => {
    if (activeBranchRootPid) {
      return getReachableProfiles(enrichedProfiles, activeBranchRootPid);
    }
    return enrichedProfiles;
  }, [enrichedProfiles, activeBranchRootPid]);


  useEffect(() => {
    const timer = setTimeout(() => {
      setShowSplash(false);
    }, 700);
    return () => clearTimeout(timer);
  }, []);

  const [focusedPid, setFocusedPid] = useState(() => localStorage.getItem('vamsha_home_pid') || null);
  const [sidebarPerson, setSidebarPerson] = useState(null);

  // Set tab/document title dynamically
  useEffect(() => {
    document.title = `${import.meta.env.VITE_APP_TITLE || 'Vamsha'} - Family Tree`;
  }, []);

  // Load profiles from server only. Never fall back to bundled/sample
  // data: on failure show a clear error with retry instead of any
  // other family's tree.
  const loadProfiles = useCallback(() => {
    setLoading(true);
    return fetchProfiles()
      .then((data) => {
        if (data.activeBranchId) {
          setActiveBranchId(data.activeBranchId);
          localStorage.setItem('vamsha_active_branch_id', data.activeBranchId);
        }
        if (data.activeBranchRootPid) {
          setActiveBranchRootPid(data.activeBranchRootPid);
          localStorage.setItem('vamsha_active_branch_root_pid', data.activeBranchRootPid);
        }
        setRawResponse(data);
        setLoadError(null);
      })
      .catch((err) => {
        console.warn('Could not fetch remote profiles:', err.message);
        setRawResponse(null);
        setProfiles([]);
        setLoadError(err.message || 'Failed to load family data.');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadProfiles(); }, [loadProfiles]);

  const handleDecryptedData = useCallback((decryptedData, branchId, rootPid) => {
    if (!decryptedData) return;
    if (branchId) {
      setActiveBranchId(branchId);
      setActiveBranchRootPid(rootPid);
    } else {
      setActiveBranchId(null);
      setActiveBranchRootPid(null);
    }
    setIsAdmin(isAdminSession());

    // Check if we have local draft in localStorage
    const localDraftStr = localStorage.getItem('vamsha_local_profiles');
    let localDraft = null;
    if (localDraftStr) {
      try {
        localDraft = JSON.parse(localDraftStr);
      } catch (e) {
        console.warn('Failed to parse local profiles draft:', e);
      }
    }

    // A masked public copy must never be treated as a local draft.
    if (localDraft && Array.isArray(localDraft) && localDraft.some(p => p && p._masked)) {
      localDraft = null;
      localStorage.removeItem('vamsha_local_profiles');
    }
    if (localDraft) {
      if (JSON.stringify(decryptedData) !== JSON.stringify(localDraft)) {
        // Mismatch between server data and local draft
        setLocalDraftConflict({ server: decryptedData, local: localDraft });
        setProfiles(localDraft);
        setSavedProfilesBaseline(decryptedData);
      } else {
        setProfiles(decryptedData);
        setSavedProfilesBaseline(decryptedData);
      }
    } else {
      setProfiles(decryptedData);
      setSavedProfilesBaseline(decryptedData);
    }
  }, []);

  const handleLogoutBranch = useCallback(() => {
    localStorage.removeItem('vamsha_active_branch_id');
    localStorage.removeItem('vamsha_active_branch_root_pid');
    clearSession();
    setIsAdmin(false);
    window.location.reload();
  }, []);


  const handleResolveConflict = (useLocal) => {
    if (!localDraftConflict) return;
    if (useLocal) {
      setProfiles(localDraftConflict.local);
      setSavedProfilesBaseline(localDraftConflict.server);
    } else {
      setProfiles(localDraftConflict.server);
      setSavedProfilesBaseline(localDraftConflict.server);
      try {
        localStorage.setItem('vamsha_local_profiles', JSON.stringify(localDraftConflict.server));
      } catch (e) {
        console.warn('Failed to save to localStorage:', e);
      }
    }
    setLocalDraftConflict(null);
  };

  // Sync focusedPid if profiles load
  useEffect(() => {
    if (visibleProfiles.length > 0) {
      const isFocusedValid = focusedPid && visibleProfiles.some(p => p.pid === focusedPid);
      if (!isFocusedValid) {
        const savedHomePid = localStorage.getItem('vamsha_home_pid');
        if (savedHomePid && visibleProfiles.some(p => p.pid === savedHomePid)) {
          setFocusedPid(savedHomePid);
        } else if (activeBranchRootPid && visibleProfiles.some(p => p.pid === activeBranchRootPid)) {
          setFocusedPid(activeBranchRootPid);
        } else {
          setFocusedPid(visibleProfiles[0].pid);
        }
      }
    }
  }, [visibleProfiles, activeBranchRootPid, focusedPid]);


  // Clear local draft conflict banner when profiles match the saved baseline
  useEffect(() => {
    if (localDraftConflict && savedProfilesBaseline && profiles && JSON.stringify(profiles) === JSON.stringify(savedProfilesBaseline)) {
      setLocalDraftConflict(null);
    }
  }, [profiles, savedProfilesBaseline, localDraftConflict]);

  const hasUnsavedChanges = useMemo(() => {
    if (!savedProfilesBaseline) return false;
    return JSON.stringify(profiles) !== JSON.stringify(savedProfilesBaseline);
  }, [profiles, savedProfilesBaseline]);

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes. Are you sure you want to leave?';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const updateProfiles = (newProfiles) => {
    setProfiles(newProfiles);
    try {
      localStorage.setItem('vamsha_local_profiles', JSON.stringify(newProfiles));
    } catch (e) {
      console.warn('Failed to save to localStorage:', e);
    }
  };

  if (showSplash || loading) {
    return <SplashScreen />;
  }

  if (loadError && !rawResponse) {
    return (
      <div style={{ minHeight: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem', textAlign: 'center' }}>
        <div style={{ background: 'white', borderRadius: '16px', padding: '2.5rem', maxWidth: '420px', boxShadow: '0 20px 60px rgba(99,19,29,0.12)' }}>
          <h2 style={{ color: 'var(--color-maroon, #63131D)', marginBottom: '0.75rem' }}>Could not load family data</h2>
          <p style={{ color: '#666', lineHeight: 1.5, marginBottom: '1.5rem' }}>
            The server could not be reached, so no family tree is shown. Please check your connection and try again.
          </p>
          <button onClick={loadProfiles} className="btn btn-primary" style={{ padding: '0.7rem 1.6rem' }}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <DecryptionGate rawData={rawResponse} loadError={loadError} onDecrypt={handleDecryptedData}>
      <Router basename={import.meta.env.BASE_URL}>
      <style>{`
        @keyframes pulseSync {
          0% { transform: scale(1); box-shadow: 0 4px 12px rgba(99, 19, 29, 0.2); }
          50% { transform: scale(1.04); box-shadow: 0 6px 20px rgba(99, 19, 29, 0.45); }
          100% { transform: scale(1); box-shadow: 0 4px 12px rgba(99, 19, 29, 0.2); }
        }
        @keyframes spinSync {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .sync-btn-container {
          position: fixed;
          top: 90px;
          right: 20px;
          z-index: 1000;
        }
        .sync-banner-btn {
          display: flex;
          align-items: center;
          gap: 8px;
          background: linear-gradient(135deg, var(--color-maroon, #63131D) 0%, #8c202d 100%);
          color: var(--color-gold, #D3BCA2);
          padding: 10px 16px;
          border-radius: 50px;
          border: 1.5px solid var(--color-gold, #D3BCA2);
          cursor: pointer;
          font-size: 0.88rem;
          font-weight: 700;
          animation: pulseSync 2s infinite ease-in-out;
          transition: all 0.2s ease;
        }
        .sync-banner-btn:hover {
          transform: translateY(-2px);
          filter: brightness(1.15);
        }
        .sync-banner-btn:active {
          transform: translateY(0);
        }
        .spinning-icon {
          animation: spinSync 1.5s linear infinite;
        }
        @media (max-width: 768px) {
          .sync-btn-container {
            top: auto;
            bottom: 80px;
            right: 20px;
          }
        }
      `}</style>

      {updateAvailable && (
        <div className="sync-btn-container">
          <button
            onClick={handleSync}
            disabled={syncing}
            className="sync-banner-btn"
          >
            <RefreshCw size={16} className={syncing ? 'spinning-icon' : ''} />
            {syncing ? 'Syncing...' : 'Sync Family Tree'}
          </button>
        </div>
      )}

      <Navigation 
        profiles={visibleProfiles}
        setFocusedPid={setFocusedPid}
        setSidebarPerson={setSidebarPerson}
        isAdmin={isAdmin}
      />
      {localDraftConflict && (
        <div style={{
          background: 'var(--color-sandalwood)',
          color: 'var(--color-maroon)',
          padding: '0.75rem 1.5rem',
          fontSize: '0.92rem',
          textAlign: 'center',
          borderBottom: '2px solid var(--color-gold)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '1rem',
          flexWrap: 'wrap',
          boxShadow: '0 4px 6px rgba(0,0,0,0.05)',
          zIndex: 999,
          position: 'relative'
        }}>
          <span style={{ fontWeight: 600 }}>
            ⚠️ లోకల్ బ్రౌజర్ మార్పులు: మీ బ్రౌజర్ లో ఉన్న మార్పులు మరియు సర్వర్ లో ఉన్న డేటా వేర్వేరుగా ఉన్నాయి.
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button 
              onClick={() => handleResolveConflict(true)} 
              className="btn btn-primary"
              style={{ padding: '0.3rem 0.8rem', fontSize: '0.85rem' }}
            >
              లోకల్ డేటా ఉంచు (Keep Local)
            </button>
            <button 
              onClick={() => handleResolveConflict(false)} 
              className="btn btn-secondary"
              style={{ padding: '0.3rem 0.8rem', fontSize: '0.85rem' }}
            >
              సర్వర్ డేటా లోడ్ చేయి (Overwrite)
            </button>
          </div>
        </div>
      )}
      {loadError && (
        <div style={{
          background: '#fff3cd', color: '#856404',
          padding: '0.5rem 1.5rem', fontSize: '0.85rem',
          textAlign: 'center', borderBottom: '1px solid #ffc107'
        }}>
          ⚠️ Could not load latest data from server. <button onClick={loadProfiles} style={{ marginLeft: '0.5rem', fontWeight: 700, cursor: 'pointer' }}>Retry</button>
        </div>
      )}
      <main className="container">
        <Suspense fallback={<div className="page-loading" role="status">Loading…</div>}>
        <Routes>
          <Route path="/" element={
            <HomePage 
              profiles={visibleProfiles} 
              deferredPrompt={deferredPrompt}
              setDeferredPrompt={setDeferredPrompt}
              activeBranchId={activeBranchId}
              onLogoutBranch={handleLogoutBranch}
              isAdmin={isAdmin}
              setFocusedPid={setFocusedPid}
              setSidebarPerson={setSidebarPerson}
            />
          } />
          <Route path="/home-person" element={<Navigate to="/" replace />} />
          <Route path="/tree" element={
            <TreeDisplay 
              profiles={visibleProfiles} 
              focusedPid={focusedPid}
              setFocusedPid={setFocusedPid}
              sidebarPerson={sidebarPerson}
              setSidebarPerson={setSidebarPerson}
            />
          } />
          <Route path="/birthdays" element={<Birthdays profiles={visibleProfiles} />} />
          <Route path="/reports" element={<Reports profiles={visibleProfiles} setFocusedPid={setFocusedPid} />} />
          <Route path="/memories" element={
            <Memories 
              profiles={profiles} 
              setProfiles={updateProfiles}
              setSavedProfilesBaseline={setSavedProfilesBaseline}
              setFocusedPid={setFocusedPid}
            />
          } />
          <Route path="/timeline" element={<Timeline profiles={visibleProfiles} setFocusedPid={setFocusedPid} />} />
          <Route path="/menu" element={<Navigate to="/" replace />} />
          <Route path="/dashboard" element={<Dashboard profiles={visibleProfiles} />} />
          <Route path="/settings" element={
            <UserSettings 
              profiles={visibleProfiles} 
              deferredPrompt={deferredPrompt} 
              setDeferredPrompt={setDeferredPrompt} 
              activeBranchId={activeBranchId}
              onLogoutBranch={handleLogoutBranch}
            />
          } />
          <Route path="/admin" element={
            <AdminGate>
              <AdminPage 
                profiles={profiles} 
                setProfiles={updateProfiles} 
                savedProfilesBaseline={savedProfilesBaseline}
                setSavedProfilesBaseline={setSavedProfilesBaseline}
              />
            </AdminGate>
          } />
          <Route path="/cloudinary-test" element={<CloudinaryUpload />} />
          <Route path="/submit-details" element={<MemberSubmission profiles={profiles} />} />
        </Routes>
        </Suspense>
      </main>
      <MobileBottomNav 
        profiles={visibleProfiles}
        focusedPid={focusedPid}
        setFocusedPid={setFocusedPid}
        sidebarPerson={sidebarPerson}
        setSidebarPerson={setSidebarPerson}
      />

      </Router>
    </DecryptionGate>
  );
}

export default App;
