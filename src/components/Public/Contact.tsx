
import React, { useState, useEffect } from 'react';
import { Mail, Phone, MapPin, Send, Loader2, CheckCircle2, AlertCircle, MessageCircle, ArrowRight } from 'lucide-react';
import { sendContactQuery, getSystemConfig } from '../../services/dataService';

const Contact: React.FC = () => {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', message: '' });
  const [status, setStatus] = useState<'IDLE' | 'LOADING' | 'SUCCESS' | 'ERROR'>('IDLE');
  const [config, setConfig] = useState({ 
    platformEmail: '',
    platformAddress: '',
    platformName: 'PakParcha AI',
    platformContact: ''
  });

  useEffect(() => {
    const load = async () => {
        try {
            const data = await getSystemConfig();
            setConfig({
                platformEmail: data.platformEmail || '',
                platformAddress: data.platformAddress || '',
                platformName: data.platformName || 'PakParcha AI',
                platformContact: data.platformContact || ''
            });
        } catch (e) {}
    };
    load();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName || !form.email || !form.message) return;
    
    setStatus('LOADING');
    try {
      await sendContactQuery(form);
      setStatus('SUCCESS');
      setForm({ firstName: '', lastName: '', email: '', message: '' });
    } catch (e) {
      setStatus('ERROR');
    }
  };

  return (
    <div className="py-12 sm:py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div className="text-center mb-12 sm:mb-16">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-50 border border-indigo-200/80 text-indigo-700 text-xs font-bold uppercase tracking-widest mb-4 shadow-sm">
          <span>🤝</span> Institutional Inquiries & Teacher Support
        </div>
        <h1 className="text-3xl sm:text-5xl font-black text-slate-900 mb-4 tracking-tight">
          Get in Touch with <span className="text-indigo-600">Our Academic Desk</span>
        </h1>
        <p className="text-slate-600 max-w-xl mx-auto text-sm sm:text-base font-medium">
          Have questions regarding institution onboarding, board pairing scheme alignment, or bulk teacher licenses? We are here to assist.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 sm:gap-12">
        <div className="bg-white p-6 sm:p-10 rounded-[2rem] sm:rounded-[2.5rem] border border-slate-200 shadow-xl">
          <h3 className="text-2xl font-black text-slate-900 mb-6 font-serif">Send us a Message</h3>
          {status === 'SUCCESS' ? (
             <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center text-emerald-600 mb-4 border border-emerald-300">
                   <CheckCircle2 size={32} />
                </div>
                <h4 className="text-xl font-bold text-slate-900">Inquiry Received!</h4>
                <p className="text-slate-500 mt-2 text-sm">Thank you for contacting our academic support team. We will get back to you shortly.</p>
                <button onClick={() => setStatus('IDLE')} className="mt-6 text-indigo-600 font-bold hover:underline text-sm">Send another message</button>
             </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">First Name</label>
                  <input type="text" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:ring-2 focus:ring-indigo-500 outline-none text-sm" placeholder="Muhammad" value={form.firstName} onChange={e => setForm({...form, firstName: e.target.value})} />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Last Name</label>
                  <input type="text" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:ring-2 focus:ring-indigo-500 outline-none text-sm" placeholder="Raza" value={form.lastName} onChange={e => setForm({...form, lastName: e.target.value})} />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Email</label>
                <input type="email" className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:ring-2 focus:ring-indigo-500 outline-none text-sm" placeholder="principal@school.edu.pk" value={form.email} onChange={e => setForm({...form, email: e.target.value})} />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Message</label>
                <textarea rows={4} className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:ring-2 focus:ring-indigo-500 outline-none resize-none text-sm" placeholder="Tell us how we can help your institution..." value={form.message} onChange={e => setForm({...form, message: e.target.value})} />
              </div>
              
              {status === 'ERROR' && (
                 <div className="flex items-center gap-2 text-rose-600 bg-rose-50 p-3 rounded-lg text-sm font-bold border border-rose-200">
                    <AlertCircle size={16} /> Failed to send message. Please try again.
                 </div>
              )}

              <button disabled={status === 'LOADING'} className="w-full py-4 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white font-black rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20 disabled:opacity-70">
                {status === 'LOADING' ? <Loader2 size={18} className="animate-spin" /> : <><Send size={18} /> Submit Inquiry</>}
              </button>
            </form>
          )}
        </div>

        <div className="space-y-8">
          <div>
            <h3 className="text-2xl font-black text-slate-900 mb-6 font-serif">Contact Information</h3>
            <div className="space-y-6">
              {config.platformAddress && <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-indigo-50 rounded-2xl flex items-center justify-center text-indigo-600 shrink-0 border border-indigo-100 shadow-sm">
                  <MapPin size={22} />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-base">Headquarters</h4>
                  <p className="text-slate-500 text-sm mt-1">{config.platformAddress}</p>
                </div>
              </div>}
              {config.platformContact && <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-indigo-50 rounded-2xl flex items-center justify-center text-indigo-600 shrink-0 border border-indigo-100 shadow-sm">
                  <Phone size={22} />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-base">Direct Helpline</h4>
                  <p className="text-slate-500 text-sm mt-1">{config.platformContact}</p>
                  <p className="text-xs text-indigo-600 font-semibold mt-1">Official WhatsApp Desk</p>
                </div>
              </div>}
              {config.platformEmail && <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-indigo-50 rounded-2xl flex items-center justify-center text-indigo-600 shrink-0 border border-indigo-100 shadow-sm">
                  <Mail size={22} />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-base">Electronic Mail</h4>
                  <p className="text-slate-500 text-sm mt-1">{config.platformEmail}</p>
                </div>
              </div>}
            </div>
          </div>

          {config.platformContact && <div className="bg-slate-900 rounded-[2rem] sm:rounded-[2.5rem] p-6 sm:p-8 text-white relative overflow-hidden border border-slate-800 shadow-2xl">
            <div className="relative z-10">
              <h4 className="font-bold text-lg mb-6 flex items-center gap-2 font-serif text-white">
                <MessageCircle size={20} className="text-indigo-400" /> WhatsApp Support
              </h4>
              <p className="text-white font-black text-xl tracking-tight mb-5 font-mono">{config.platformContact}</p>
              <a
                href={`https://wa.me/${config.platformContact.replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="w-full py-3.5 bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-widest flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-900/30"
              >
                Chat Directly on WhatsApp <ArrowRight size={14} />
              </a>
            </div>
          </div>}
        </div>
      </div>
    </div>
  );
};

export default Contact;
