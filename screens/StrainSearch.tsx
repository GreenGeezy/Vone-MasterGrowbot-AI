import React, { useState, useEffect } from 'react';
import { Search, Plus, X, Camera, Sparkles, Sprout, ChevronRight } from 'lucide-react';
import { STRAIN_LIBRARY } from '../data/library';
import { getCustomStrains, saveCustomStrain, uploadImage } from '../services/dbService';
import { getStrainInsights } from '../services/geminiService';
import { Strain } from '../types';
import { Camera as CapacitorCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { PHOTO_SETTINGS } from '../services/photoSize';
import sproutIcon from '../src/assets/images/sprout-icon.png';
import { matchesStrainSearch } from '../utils/strainSearch';
import PremiumCatalog from '../components/PremiumCatalog';
import { StrainDetailModal } from '../components/StrainDetailModal';
import {proFirstRelease} from '../services/releaseFeatures';

interface StrainSearchProps {
    onAddPlant: (strain: Strain) => void; // Callback to add to Garden
}

const StrainSearch: React.FC<StrainSearchProps> = ({ onAddPlant }) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [activeTab, setActiveTab] = useState<'All' | 'Autoflower' | 'Indica' | 'Sativa' | 'Hybrid'>('All');
    const [customStrains, setCustomStrains] = useState<Strain[]>([]);

    // Modals
    const [showAddModal, setShowAddModal] = useState(false);
    const [selectedStrain, setSelectedStrain] = useState<Strain | null>(null);

    // New Strain Form
    const [newStrain, setNewStrain] = useState<Partial<Strain>>({ name: '', type: 'Hybrid', description: '' });
    const [newStrainImage, setNewStrainImage] = useState<string | null>(null); // Base64 or WebPath
    const [isAiLoading, setIsAiLoading] = useState(false);
    const [aiInsight, setAiInsight] = useState<string | null>(null);

    useEffect(() => {
        loadCustomStrains();
    }, []);

    const loadCustomStrains = () => {
        setCustomStrains(getCustomStrains());
    };

    const filteredStrains = [
        ...STRAIN_LIBRARY,
        ...customStrains
    ].filter(s => (activeTab === 'All' || (activeTab === 'Autoflower' ? s.autoflower : s.type === activeTab)) && matchesStrainSearch(s, searchQuery));

    // --- ACTIONS ---

    const handlePhoto = async (source: CameraSource) => {
        try {
            const image = await CapacitorCamera.getPhoto({
                ...PHOTO_SETTINGS,
                resultType: CameraResultType.DataUrl, // Base64 for easy local storage
                source: source
            });
            if (image.dataUrl) setNewStrainImage(image.dataUrl);
        } catch (e) { console.log("Camera cancelled"); }
    };

    const handleSaveCustom = () => {
        if (!newStrain.name) return alert("Please enter a strain name.");

        const strainToSave = {
            ...newStrain,
            imageUri: newStrainImage, // Save the base64 string directly for offline support
            thc_level: '',
            cbd_level: '',
            most_common_terpene: ''
        };

        saveCustomStrain(strainToSave);
        loadCustomStrains();
        setShowAddModal(false);
        setNewStrain({ name: '', type: 'Hybrid', description: '' });
        setNewStrainImage(null);
    };

    const handleGetInsights = async () => {
        if (!selectedStrain) return;
        setIsAiLoading(true);
        setAiInsight(null);
        const result = await getStrainInsights(selectedStrain.name, selectedStrain.description);
        setAiInsight(result);
        setIsAiLoading(false);
    };

    // --- RENDER HELPERS ---

    const StrainCard = ({ strain, onClick }: { strain: Strain, onClick: () => void }) => {
        // Use Sprout Icon as default if no URI is present
        const [imgSrc, setImgSrc] = useState(strain.imageUri || sproutIcon);

        return (
            <button type="button" onClick={onClick} className="w-full bg-white rounded-lg p-3 shadow-sm border border-gray-100 grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3 active:scale-[0.99] transition-transform text-left">
                <div className="w-14 h-14 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0 relative">
                    <img
                        src={imgSrc}
                        onError={() => setImgSrc(sproutIcon)} // Fallback to icon
                        className="w-full h-full object-cover"
                        alt={strain.name}
                    />
                    {strain.userCreated && (
                        <div className="absolute top-0 right-0 bg-blue-500 w-3 h-3 rounded-bl-lg"></div>
                    )}
                </div>
                <div className="min-w-0">
                    <h3 className="font-black text-gray-900 leading-tight break-words">{strain.name}</h3>
                    <p className="text-[10px] font-bold text-gray-500 uppercase mt-1">{strain.type}{strain.autoflower ? ' · Autoflower' : ''}</p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[11px] font-bold text-gray-700">
                        {strain.thc_level && strain.thc_level !== 'Not established' && <span><span className="text-gray-400">Reported THC</span> {strain.thc_level}</span>}
                        {strain.cbd_level && strain.cbd_level !== 'Not established' && !strain.autoflower && <span><span className="text-gray-400">Reported CBD</span> {strain.cbd_level}</span>}
                        {strain.days_to_harvest && <span><span className="text-gray-400">Harvest</span> {strain.days_to_harvest.replace(/ from .*/, '')}</span>}
                    </div>
                </div>
                <ChevronRight size={20} className="text-gray-300" />
            </button>
        );
    };


    return (
        <div className="bg-surface min-h-screen pb-[calc(6rem+env(safe-area-inset-bottom))] pt-[calc(3rem+env(safe-area-inset-top))] px-5 flex flex-col font-sans overflow-x-hidden">

            {/* 1. Header */}
            <div className="mb-6">
                <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight mb-2">
                    What are you <br />
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-green-500 to-emerald-700">growing?</span>
                </h1>
            </div>

            {/* 2. Search & Tabs */}
            <div className="flex gap-2 mb-6">
                <div className="flex-1 relative">
                    <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                        placeholder="Search strains..."
                        className="w-full bg-white py-3 pl-12 pr-4 rounded-xl shadow-sm border border-gray-100 font-bold text-sm outline-none focus:ring-2 focus:ring-green-500/20"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                    />
                </div>
                <button onClick={() => setShowAddModal(true)} className="w-12 h-12 bg-gray-900 text-white rounded-xl flex items-center justify-center shadow-lg active:scale-95 transition-transform">
                    <Plus size={24} />
                </button>
            </div>

            <div className="strain-filters" role="group" aria-label="Strain type">
                {(['All', 'Autoflower', 'Indica', 'Sativa', 'Hybrid'] as const).map(tab => <button key={tab} type="button" aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)}>{tab === 'Autoflower' ? 'Autoflowers' : tab}</button>)}
            </div>

            {/* 3. List */}
            {proFirstRelease && <PremiumCatalog onAddPlant={onAddPlant} search={searchQuery} proMatches={filteredStrains.length} />}
            <div className="flex-1 space-y-3 overflow-y-auto -mx-5 px-5 pb-[calc(6rem+env(safe-area-inset-bottom))]">
                <p className="text-xs font-bold text-gray-400">{filteredStrains.length} strains</p>
                {customStrains.length > 0 && searchQuery === '' && (
                    <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest mt-2 mb-1">Your Genetics</h3>
                )}

                {filteredStrains.map((s, i) => (
                    <StrainCard key={s.id || i} strain={s} onClick={() => setSelectedStrain(s)} />
                ))}

                {filteredStrains.length === 0 && (
                    <div className="text-center py-10 opacity-50">
                        <Sprout size={48} className="mx-auto mb-2 text-gray-300" />
                        <p className="font-bold text-gray-400">Not in your library yet.</p>
                        <button onClick={() => setShowAddModal(true)} className="text-green-600 font-bold text-sm mt-2">Add Custom Strain</button>
                    </div>
                )}
            </div>

            {/* --- ADD MODAL --- */}
            {showAddModal && (
                <div className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-center justify-center p-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] animate-in fade-in overflow-y-auto">
                    <div className="bg-white w-full max-w-sm rounded-lg p-5 shadow-2xl animate-in zoom-in-95 max-h-full overflow-y-auto">
                        <div className="flex justify-between items-center mb-6">
                            <h2 className="text-xl font-black text-gray-900">Add Genetics</h2>
                            <button onClick={() => setShowAddModal(false)} className="p-2 bg-gray-100 rounded-full"><X size={20} /></button>
                        </div>

                        <div className="space-y-4">
                            {/* Image Upload */}
                            <div
                                onClick={() => handlePhoto(CameraSource.Prompt)}
                                className="w-full h-40 bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200 flex flex-col items-center justify-center cursor-pointer hover:bg-gray-100 transition-colors relative overflow-hidden"
                            >
                                {newStrainImage ? (
                                    <img src={newStrainImage} className="w-full h-full object-cover" alt="Preview" />
                                ) : (
                                    <>
                                        <div className="bg-white p-3 rounded-full shadow-sm mb-2"><Camera size={24} className="text-gray-400" /></div>
                                        <span className="text-xs font-bold text-gray-400">Tap to add photo</span>
                                    </>
                                )}
                            </div>

                            <input
                                placeholder="Strain Name (e.g. Purple Haze)"
                                className="w-full bg-gray-50 p-4 rounded-xl font-bold text-gray-900 outline-none focus:ring-2 focus:ring-green-500/20"
                                value={newStrain.name}
                                onChange={e => setNewStrain({ ...newStrain, name: e.target.value })}
                            />

                            <div className="flex gap-2">
                                {['Indica', 'Sativa', 'Hybrid'].map(type => (
                                    <button
                                        key={type}
                                        onClick={() => setNewStrain({ ...newStrain, type: type as any })}
                                        className={`flex-1 py-3 rounded-xl text-xs font-bold uppercase transition-colors ${newStrain.type === type ? 'bg-green-100 text-green-700 border border-green-200' : 'bg-gray-50 text-gray-400 border border-transparent'}`}
                                    >
                                        {type}
                                    </button>
                                ))}
                            </div>

                            <textarea
                                placeholder="Notes / Description..."
                                rows={3}
                                className="w-full bg-gray-50 p-4 rounded-xl font-medium text-gray-600 outline-none resize-none text-sm"
                                value={newStrain.description}
                                onChange={e => setNewStrain({ ...newStrain, description: e.target.value })}
                            />

                            <button
                                onClick={handleSaveCustom}
                                className="w-full py-4 bg-gray-900 text-white rounded-xl font-black text-sm uppercase tracking-wider shadow-xl active:scale-95 transition-transform"
                            >
                                Save Strain
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* --- DETAIL MODAL --- */}
            {selectedStrain && (
                <StrainDetailModal
                    strain={selectedStrain}
                    onClose={() => setSelectedStrain(null)}
                    onAdd={onAddPlant}
                />
            )}

        </div >
    );
};

export default StrainSearch;
