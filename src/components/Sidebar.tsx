
import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  FilePlus,
  FolderOpen,
  Users,
  CreditCard,
  Settings,
  LogOut,
  Building2,
  Database,
  BarChart3,
  HelpCircle,
  X,
  BookOpen,
  Zap,
  History,
  Lock,
  Newspaper,
  MessageSquare,
  GraduationCap,
  CheckSquare,
  FileSpreadsheet,
  Layers
} from 'lucide-react';
import { User, UserRole, SystemConfig, School } from '../types';
import { getPlans } from '../services/dataService';

interface SidebarProps {
  user: User;
  activeView: string;
  onNavigate: (view: string) => void;
  onLogout: () => void;
  isOpen: boolean;
  onClose: () => void;
  systemConfig: SystemConfig;
  school?: School | null; // Added School prop
}

interface MenuItem {
  id: string;
  label: string;
  icon: React.ElementType;
  group?: string;
  restricted?: boolean;
  requiresOnlineTest?: boolean;
}

const Sidebar: React.FC<SidebarProps> = ({ user, activeView, onNavigate, onLogout, isOpen, onClose, systemConfig, school }) => {
  const isOwner = user.role === UserRole.SUPER_ADMIN;
  const isTeacher = user.role === UserRole.TEACHER;
  const isStudent = user.role === UserRole.STUDENT;
  const [isGenerationLocked, setIsGenerationLocked] = useState(false);
  const [isOnlineTestEnabled, setIsOnlineTestEnabled] = useState(true);
  const planHasOnlineTest = (features: any) =>
    Array.isArray(features) && features.some((f: any) => {
      const s = String(f || '').toLowerCase();
      return s.includes('online') && (s.includes('test') || s.includes('exam'));
    });

  // Check subscription status to lock/unlock Generate feature
  useEffect(() => {
    const checkLimits = async () => {
      if (isOwner || !school) {
        setIsGenerationLocked(false);
        setIsOnlineTestEnabled(true);
        return;
      }

      try {
        const plans = await getPlans();
        const currentPlan = school.subscriptionPlan ? plans.find((p: any) => p.name === school.subscriptionPlan) : null;
        const hasOnlineTest = planHasOnlineTest(currentPlan?.features);
        setIsOnlineTestEnabled(!!hasOnlineTest);

        if (user.role === UserRole.STUDENT) {
          setIsGenerationLocked(false);
          return;
        }

        // 1. Expiry Check
        const isExpired = (school.validTill && school.validTill !== 'Unlimited')
          ? new Date(school.validTill).getTime() < Date.now()
          : false;

        // 2. Usage Limit Check
        const limit = currentPlan?.limits?.papers || 0;
        const used = school.stats?.papersCount || 0;
        const isLimitReached = limit > 0 && used >= limit;

        setIsGenerationLocked(isExpired || isLimitReached);
      } catch (e) {
        console.error("Failed to validate subscription limits in sidebar", e);
      }
    };
    checkLimits();
  }, [school, isOwner]);

  const schoolMenu: MenuItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Paper Studio' },
    { id: 'generate', label: 'Generate Paper', icon: FilePlus, group: 'Paper Studio', restricted: true },
    { id: 'saved', label: 'Saved Papers', icon: FolderOpen, group: 'Paper Studio' },
    { id: 'staff', label: 'Staff & Teachers', icon: Users, group: 'School & Exams' },
    { id: 'students', label: 'Student Manager', icon: GraduationCap, group: 'School & Exams', requiresOnlineTest: true },
    { id: 'grading', label: 'Exam Grading', icon: CheckSquare, group: 'School & Exams', requiresOnlineTest: true },
    { id: 'results', label: 'Result Center', icon: FileSpreadsheet, group: 'School & Exams', requiresOnlineTest: true },
    { id: 'analytics', label: 'Performance', icon: BarChart3, group: 'Administration' },
    { id: 'billing', label: 'Subscription', icon: CreditCard, group: 'Administration' },
    { id: 'inquiries', label: 'Inquiries', icon: MessageSquare, group: 'Administration' },
    { id: 'activity', label: 'Activity Log', icon: History, group: 'Administration' },
  ];

  const ownerMenu: MenuItem[] = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, group: 'Workspace' },
    { id: 'generate', label: 'Generate Paper', icon: FilePlus, group: 'Workspace' },
    { id: 'schemes', label: 'Pairing Schemes', icon: Layers, group: 'Curriculum & Bank' },
    { id: 'curriculum', label: 'Curriculum', icon: BookOpen, group: 'Curriculum & Bank' },
    { id: 'questions', label: 'Question Bank', icon: Database, group: 'Curriculum & Bank' },
    { id: 'content', label: 'Content CMS', icon: Newspaper, group: 'Curriculum & Bank' },
    { id: 'schools', label: 'Schools', icon: Building2, group: 'Platform' },
    { id: 'users', label: 'System Users', icon: Users, group: 'Platform' },
    { id: 'plans', label: 'Plans & Pricing', icon: Zap, group: 'Platform' },
    { id: 'revenue', label: 'Revenue', icon: BarChart3, group: 'Platform' },
    { id: 'inquiries', label: 'Inquiries', icon: MessageSquare, group: 'Platform' },
    { id: 'activity', label: 'System Audit', icon: History, group: 'Platform' },
  ];

  const studentMenu: MenuItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'exams', label: 'My Exams', icon: Newspaper, requiresOnlineTest: true },
    { id: 'results', label: 'My Results', icon: FileSpreadsheet, requiresOnlineTest: true },
    { id: 'support', label: 'Support', icon: HelpCircle },
  ];

  const teacherMenu: MenuItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'generate', label: 'Generate Paper', icon: FilePlus, restricted: true },
    { id: 'saved', label: 'Saved Papers', icon: FolderOpen },
    { id: 'grading', label: 'Exam Grading', icon: CheckSquare, requiresOnlineTest: true },
    { id: 'results', label: 'Result Center', icon: FileSpreadsheet, requiresOnlineTest: true },
    { id: 'support', label: 'Support', icon: HelpCircle },
  ];

  let menuItems: MenuItem[];
  if (isOwner) menuItems = ownerMenu;
  else if (isTeacher) menuItems = teacherMenu;
  else if (isStudent) menuItems = studentMenu;
  else menuItems = schoolMenu;

  // Determine Logo and Title based on Role
  const hasSchoolLogo = !isOwner && !!school?.logo;
  const displayLogo = hasSchoolLogo ? school?.logo : systemConfig.platformLogo;
  const displayTitle = (!isOwner && school?.name) ? school.name : systemConfig.platformName;

  return (
    <div className={`fixed inset-y-0 left-0 z-50 w-72 bg-[#0F172A] flex flex-col h-full text-slate-300 border-r border-slate-800 transform transition-transform duration-200 ease-in-out md:relative md:translate-x-0 shadow-xl ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}>
      {/* Header */}
      <div className="h-24 flex flex-col justify-center px-5 border-b border-slate-800 bg-slate-900/60 shrink-0 relative">
        <div className="flex items-center gap-3 text-white overflow-hidden">
          {isOwner ? (
            /* Super Admin: Full PakParcha Typography Logo */
            displayLogo ? (
              <div className="h-14 w-auto max-w-[200px] flex items-center justify-start overflow-hidden shrink-0">
                <img src={displayLogo} alt="PakParcha Logo" className="h-full w-auto max-w-full object-contain drop-shadow" />
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 bg-emerald-600 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-500/25 shrink-0">
                  <LayoutDashboard size={20} className="text-white" />
                </div>
                <div className="flex flex-col overflow-hidden">
                  <span className="font-bold text-sm tracking-tight truncate leading-tight">{displayTitle}</span>
                  <span className="text-[10px] text-emerald-400 font-bold uppercase tracking-widest truncate">Super Admin</span>
                </div>
              </div>
            )
          ) : (
            /* School Admin, Teacher, Student: Institution Logo & Name Badge */
            <div className="flex items-center gap-3 overflow-hidden">
              <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 p-1.5 flex items-center justify-center overflow-hidden shrink-0 shadow-sm backdrop-blur-sm">
                {displayLogo ? (
                  <img src={displayLogo} alt="School Logo" className="w-full h-full object-contain" />
                ) : (
                  <Building2 size={22} className="text-emerald-400" />
                )}
              </div>
              <div className="flex flex-col overflow-hidden">
                <span className="font-bold text-sm tracking-tight text-white truncate leading-tight">{displayTitle}</span>
                <span className="text-[10px] text-slate-400 font-medium uppercase tracking-widest truncate">
                  {isTeacher ? 'Teacher Portal' : isStudent ? 'Student Portal' : 'School Admin'}
                </span>
              </div>
            </div>
          )}
        </div>
        <button onClick={onClose} className="md:hidden absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors">
          <X size={20} />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-4 px-3.5 space-y-4 overflow-y-auto custom-scrollbar">
        {(() => {
          const groups: Array<{ title: string; items: MenuItem[] }> = [];
          menuItems.forEach((item) => {
            const groupTitle = item.group || (isOwner ? 'Administration' : 'Main Menu');
            const existing = groups.find(g => g.title === groupTitle);
            if (existing) existing.items.push(item);
            else groups.push({ title: groupTitle, items: [item] });
          });

          return groups.map((group) => (
            <div key={group.title} className="space-y-1">
              <div className="px-3 mb-1.5 text-[10px] font-black text-slate-500 uppercase tracking-[0.18em]">
                {group.title}
              </div>
              {group.items.map((item) => {
                const isLocked = (item.restricted && isGenerationLocked) || (item.requiresOnlineTest && !isOnlineTestEnabled);
                const isActive = activeView === item.id;

                return (
                  <button
                    key={item.id}
                    disabled={isLocked}
                    onClick={() => {
                      if (!isLocked) {
                        onNavigate(item.id);
                        onClose();
                      }
                    }}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all duration-200 group relative ${isLocked
                        ? 'opacity-50 cursor-not-allowed hover:bg-transparent'
                        : isActive
                          ? 'bg-gradient-to-r from-indigo-600/25 to-violet-600/10 text-white border border-indigo-500/40 shadow-sm font-semibold'
                          : 'hover:bg-slate-800/60 hover:text-white border border-transparent text-slate-300'
                      }`}
                  >
                    {isActive && !isLocked && (
                      <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-indigo-400" />
                    )}
                    <div className="flex items-center gap-3 min-w-0">
                      {isLocked ? (
                        <Lock size={18} className="text-slate-500 shrink-0" />
                      ) : (
                        <item.icon size={18} className={`shrink-0 ${isActive ? 'text-indigo-400' : 'text-slate-400 group-hover:text-white transition-colors'}`} />
                      )}
                      <span className="font-medium text-sm truncate">{item.label}</span>
                    </div>
                    {isLocked && (
                      <span className="text-[9px] font-bold bg-slate-800 px-1.5 py-0.5 rounded text-slate-500 uppercase shrink-0">
                        {item.requiresOnlineTest && !isOnlineTestEnabled ? 'Upgrade' : 'Locked'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ));
        })()}

        <div className="space-y-1 pt-2 border-t border-slate-800/80">
          <div className="px-3 mb-1.5 text-[10px] font-black text-slate-500 uppercase tracking-[0.18em]">
            System
          </div>
          <button
            onClick={() => { onNavigate('settings'); onClose(); }}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all duration-200 group relative ${activeView === 'settings' ? 'bg-gradient-to-r from-indigo-600/25 to-violet-600/10 text-white border border-indigo-500/40 font-semibold' : 'hover:bg-slate-800/60 hover:text-white text-slate-300 border border-transparent'}`}
          >
            {activeView === 'settings' && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-indigo-400" />}
            <Settings size={18} className={activeView === 'settings' ? 'text-indigo-400' : 'text-slate-400 group-hover:text-white transition-colors'} />
            <span className="font-medium text-sm">Settings</span>
          </button>
          <button
            onClick={() => { onNavigate('support'); onClose(); }}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all duration-200 group relative ${activeView === 'support' ? 'bg-gradient-to-r from-indigo-600/25 to-violet-600/10 text-white border border-indigo-500/40 font-semibold' : 'hover:bg-slate-800/60 hover:text-white text-slate-300 border border-transparent'}`}
          >
            {activeView === 'support' && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-indigo-400" />}
            <HelpCircle size={18} className={activeView === 'support' ? 'text-indigo-400' : 'text-slate-400 group-hover:text-white transition-colors'} />
            <span className="font-medium text-sm">Support</span>
          </button>
        </div>
      </nav>

      {/* User Profile Footer */}
      <div className="p-4 border-t border-slate-800 bg-slate-900 shrink-0">
        <div className="flex items-center gap-3 mb-4 px-1">
          {user.avatar ? (
            <img
              src={user.avatar}
              alt={user.name}
              className="w-10 h-10 rounded-full border-2 border-slate-700 object-cover"
            />
          ) : (
            <div className="w-10 h-10 rounded-full border-2 border-slate-700 bg-brand flex items-center justify-center text-white font-bold text-sm">
              {user.name?.charAt(0)?.toUpperCase() || '?'}
            </div>
          )}
          <div className="flex-1 overflow-hidden">
            <h4 className="text-sm font-semibold text-white truncate">{user.name}</h4>
            <p className="text-xs text-slate-500 truncate capitalize">
              {user.role.replace('_', ' ').toLowerCase()}
            </p>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30 border border-slate-700 transition-all text-sm font-medium text-slate-300"
        >
          <LogOut size={16} />
          Sign Out
        </button>
      </div>
    </div>
  );
};

export default Sidebar;
