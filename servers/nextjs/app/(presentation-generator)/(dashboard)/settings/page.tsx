import React from 'react'
import { redirect } from 'next/navigation'
import SettingPage from './SettingPage'
import { getServerAuthStatus } from '@/utils/serverAuth'
import { getSettingsView } from '@/utils/settingsAccess'

export const metadata = {
  title: 'Configurações | Rainha do PPT',
  description: 'Página de configurações',
}
const page = async () => {
  const status = await getServerAuthStatus()

  // Configurações (provedores de IA) são só do admin; usuários usam o perfil.
  if (getSettingsView(status.role) !== 'admin') {
    redirect('/perfil')
  }
  return <SettingPage />
}

export default page
