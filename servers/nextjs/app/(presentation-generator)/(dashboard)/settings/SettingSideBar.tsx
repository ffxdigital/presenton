import React from 'react'
import { LogOut, Search, Shield, ShieldCheck } from 'lucide-react'
import { IMAGE_PROVIDERS, LLM_PROVIDERS } from '@/utils/providerConstants'
import { useSelector } from 'react-redux'
import { RootState } from '@/store/store'

export type SettingsSection = 'text-provider' | 'image-provider' | 'web-search-provider' | 'privacy' | 'admin' | 'session'

const SettingSideBar = ({ selectedProvider, setSelectedProvider, presentonSelected = false, className = '' }: { selectedProvider: SettingsSection, setSelectedProvider: (provider: SettingsSection) => void, presentonSelected?: boolean, className?: string }) => {
    const { llm_config } = useSelector((state: RootState) => state.userConfig)
    const textProviderIcon = LLM_PROVIDERS[llm_config.LLM as keyof typeof LLM_PROVIDERS]?.icon
    const imageProviderIcon = IMAGE_PROVIDERS[llm_config.IMAGE_PROVIDER as keyof typeof IMAGE_PROVIDERS]?.icon || '/providers/pexel.png'
    return (
        <div className={`w-full max-w-[230px] h-screen px-3 pt-[22px] border-r border-[#E3E6EB] bg-white flex flex-col ${className}`}>
            <p className='text-xs text-black  font-medium border-b mt-[3.15rem]  border-[#E3E6EB] pb-3.5'>FILTRAR POR:</p>
            <div className='mt-6 flex-1'>
                <p className='text-[#3A3A3A] text-xs font-medium pb-2.5'>Selecionar provedor</p>
                <div className='space-y-2.5'>
                    <button className={` w-full rounded-[8px] px-3 py-4 flex items-center gap-1.5 border  ${selectedProvider === 'text-provider' ? 'bg-[#E6F3FB] border-[#0078D4]/40' : 'bg-white border-[#E3E6EB]'}`} onClick={() => setSelectedProvider('text-provider')}>
                        <div className='relative w-[18px] h-[18px] rounded-full overflow-hidden border border-[#E3E6EB]'>

                            <img src={textProviderIcon} className=' object-cover w-full h-full overflow-hidden' alt='Provedor' />
                        </div>
                        <p className='text-[#191919] text-xs  font-medium' >Provedor de texto</p>
                    </button>
                    {!presentonSelected ? (
                        <>
                            <button className={` w-full rounded-[8px] px-3 py-4 flex items-center gap-1.5 border  ${selectedProvider === 'image-provider' ? 'bg-[#E6F3FB] border-[#0078D4]/40' : 'bg-white border-[#E3E6EB]'}`} onClick={() => setSelectedProvider('image-provider')}>
                                <div className='relative w-[18px] h-[18px] rounded-full overflow-hidden border border-[#E3E6EB]'>
                                    <img src={imageProviderIcon} className=' object-cover w-full h-full overflow-hidden' alt='Provedor de imagens' />
                                </div>
                                <p className='text-[#191919] text-xs  font-medium' >Provedor de imagens</p>
                            </button>
                            <button className={` w-full rounded-[8px] px-3 py-4 flex items-center gap-1.5 border  ${selectedProvider === 'web-search-provider' ? 'bg-[#E6F3FB] border-[#0078D4]/40' : 'bg-white border-[#E3E6EB]'}`} onClick={() => setSelectedProvider('web-search-provider')}>
                                <div className='relative w-[18px] h-[18px] rounded-full overflow-hidden border border-[#E3E6EB] flex items-center justify-center bg-white'>
                                    <Search className='w-3 h-3 text-[#0064B0]' />
                                </div>
                                <p className='text-[#191919] text-xs font-medium'>Provedor de busca na web</p>
                            </button>
                        </>
                    ) : null}
                </div>
            </div>

            <div className='border-t border-[#E3E6EB] py-5 relative z-50'>
                <p className='text-[#3A3A3A] text-xs font-medium pb-2.5'>Outros</p>
                <div className='space-y-2.5'>
                    <button
                        className={`w-full rounded-[8px] p-3 py-4 flex items-center gap-1.5 border ${selectedProvider === 'privacy' ? 'bg-[#E6F3FB] border-[#0078D4]/40' : 'bg-white border-[#E3E6EB]'}`}
                        onClick={() => setSelectedProvider('privacy')}
                    >
                        <div className='relative w-6 h-6 rounded-full overflow-hidden border border-[#E3E6EB] flex items-center justify-center bg-white'>
                            <Shield className='w-3.5 h-3.5 text-[#0064B0]' />
                        </div>
                        <p className='text-[#191919] text-xs font-medium'>Análise de uso</p>
                    </button>
                    <button
                        className={`w-full rounded-[8px] p-3 py-4 flex items-center gap-1.5 border ${selectedProvider === 'admin' ? 'bg-[#E6F3FB] border-[#0078D4]/40' : 'bg-white border-[#E3E6EB]'}`}
                        onClick={() => setSelectedProvider('admin')}
                    >
                        <div className='relative w-6 h-6 rounded-full overflow-hidden border border-[#E3E6EB] flex items-center justify-center bg-white'>
                            <ShieldCheck className='w-3.5 h-3.5 text-[#0064B0]' />
                        </div>
                        <p className='text-[#191919] text-xs font-medium'>Administração</p>
                    </button>
                    <button
                        className={`w-full rounded-[8px] p-3 py-4 flex items-center gap-1.5 border ${selectedProvider === 'session' ? 'bg-[#E6F3FB] border-[#0078D4]/40' : 'bg-white border-[#E3E6EB]'}`}
                        onClick={() => setSelectedProvider('session')}
                    >
                        <div className='relative w-6 h-6 rounded-full overflow-hidden border border-[#E3E6EB] flex items-center justify-center bg-white'>
                            <LogOut className='w-3.5 h-3.5 text-[#0064B0]' />
                        </div>
                        <p className='text-[#191919] text-xs font-medium'>Sair</p>
                    </button>
                </div>
            </div>
        </div>
    )
}

export default SettingSideBar
