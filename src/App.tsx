import { StyleProvider } from "@ant-design/cssinjs";
import { QueryClientProvider } from "@tanstack/react-query";
import { App as AntApp, ConfigProvider } from "antd";
import { lazy, Suspense } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import MainLayout from "./layouts/MainLayout";
import { queryClient } from "./lib/queryClient";
import ContainerListPage from "./pages/containers/ContainerListPage";
import ContainerDetailPage from "./pages/containers/detail/ContainerDetailPage";
import GroupDetailPage from "./pages/containers/group/GroupDetailPage";
import ImageDetailPage from "./pages/images/detail/ImageDetailPage";
import ImageListPage from "./pages/images/ImageListPage";
import KubeObjectDetailPage from "./pages/kubernetes/detail/KubeObjectDetailPage";
import KubernetesWorkspacePage from "./pages/kubernetes/KubernetesWorkspacePage";
import LogsPage from "./pages/logs/LogsPage";
import SettingsPage from "./pages/settings/SettingsPage";
import VolumeDetailPage from "./pages/volumes/VolumeDetailPage";
import VolumeListPage from "./pages/volumes/VolumeListPage";
import { useAppearanceStore } from "./stores/appearanceStore";
import { getTheme } from "./theme/antdTheme";
import ThemeEffects from "./theme/ThemeEffects";

const ComponentGallery = import.meta.env.DEV ? lazy(() => import("./pages/dev/ComponentGallery")) : null;

function ThemedApp() {
  const antdTheme = useAppearanceStore((state) => getTheme(state.themeId).antd);
  return (
    <StyleProvider layer>
      <ConfigProvider theme={antdTheme}>
        <AntApp>
          <QueryClientProvider client={queryClient}>
            <HashRouter>
              <Routes>
                <Route element={<MainLayout />}>
                  <Route index element={<Navigate to="containers" replace />} />
                  <Route path="containers" element={<ContainerListPage />} />
                  <Route path="containers/group/:project" element={<GroupDetailPage />} />
                  <Route path="containers/:id" element={<ContainerDetailPage />} />
                  <Route path="logs" element={<LogsPage />} />
                  <Route path="images" element={<ImageListPage />} />
                  <Route path="images/:id" element={<ImageDetailPage />} />
                  <Route path="volumes" element={<VolumeListPage />} />
                  <Route path="volumes/:name" element={<VolumeDetailPage />} />
                  <Route path="kubernetes" element={<KubernetesWorkspacePage />} />
                  <Route path="kubernetes/:kind/:namespace/:name" element={<KubeObjectDetailPage />} />
                  <Route path="settings" element={<SettingsPage />} />
                  {ComponentGallery ? (
                    <Route
                      path="dev/components"
                      element={
                        <Suspense fallback={null}>
                          <ComponentGallery />
                        </Suspense>
                      }
                    />
                  ) : null}
                </Route>
              </Routes>
            </HashRouter>
          </QueryClientProvider>
        </AntApp>
      </ConfigProvider>
    </StyleProvider>
  );
}

export default function App() {
  return (
    <>
      <ThemeEffects />
      <ThemedApp />
    </>
  );
}
