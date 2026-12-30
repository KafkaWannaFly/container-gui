import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App, Button, Result, Spin } from "antd";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeftOutlined,
  BlockOutlined,
  CopyOutlined,
  DeleteOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
} from "../../../components/icons";
import TabTransition from "../../../components/TabTransition";
import { Mono } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { queryKeys } from "../../../lib/queryClient";
import { removeImage } from "../../../services/tauriApi";
import { shortId } from "../../../types/docker";
import BuildTab from "./BuildTab";
import ContainersTab from "./ContainersTab";
import ImageDetailHeader, { TAB_KEYS, type TabKey } from "./ImageDetailHeader";
import OverviewTab from "./OverviewTab";
import { useImageDetail } from "./useImageDetail";

export default function ImageDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { modal, message } = App.useApp();
  const [params, setParams] = useSearchParams();

  const tabParam = params.get("tab");
  const tab: TabKey = TAB_KEYS.includes(tabParam as TabKey) ? (tabParam as TabKey) : "overview";
  const setTab = (key: string) => setParams({ tab: key }, { replace: true });

  const {
    inspect,
    image,
    repo,
    tags,
    sortedTags,
    tag,
    containers,
    usedTags,
    history,
    layerCount,
    withContent,
  } = useImageDetail(id);

  const remove = useMutation({
    mutationFn: () => removeImage(id, true),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.images() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
      message.success("Image deleted");
      void navigate("/images");
    },
    onError: (err: Error) => message.error(err.message),
  });

  const onCopy = (text: string, what: string) => {
    void navigator.clipboard.writeText(text).then(
      () => message.success(`${what} copied`),
      () => message.error("Clipboard unavailable"),
    );
  };

  const title = !image ? "" : repo === "<none>" || !tag ? shortId(image.Id) : `${repo}:${tag}`;

  const confirmDelete = () => {
    if (!image) return;
    modal.confirm({
      title: "Delete image?",
      centered: true,
      okText: "Delete",
      okType: "danger",
      content: (
        <span>
          <Mono>{title}</Mono>
          {tags.length > 1 ? ` and all ${tags.length} of its tags` : ""} will be deleted.
          {containers.length ? ` ${containers.length} container(s) still reference it.` : ""}
        </span>
      ),
      onOk: () => remove.mutateAsync(),
    });
  };

  const tabMeta = [
    { key: "overview", label: "Overview", icon: <InfoCircleOutlined /> },
    { key: "build", label: "Build", icon: <HistoryOutlined /> },
    { key: "containers", label: "Containers", icon: <BlockOutlined /> },
  ];

  usePageCommands([
    {
      id: "image.back",
      group: "Image",
      label: "Back to images",
      keywords: "back images list navigation",
      icon: <ArrowLeftOutlined />,
      action: () => void navigate("/images"),
    },
    {
      id: "image.delete",
      group: "Image",
      label: "Delete image",
      keywords: "delete remove image",
      icon: <DeleteOutlined />,
      danger: true,
      badge: title || undefined,
      disabled: !image || remove.isPending,
      action: confirmDelete,
    },
    {
      id: "image.copy-id",
      group: "Image",
      label: "Copy image ID",
      keywords: "copy id image",
      icon: <CopyOutlined />,
      disabled: !image,
      action: () => image && onCopy(image.Id, "Image ID"),
    },
    {
      id: "image.copy-reference",
      group: "Image",
      label: "Copy image reference",
      keywords: "copy reference tag image",
      icon: <CopyOutlined />,
      disabled: !image || !tag,
      action: () => {
        if (!image) return;
        onCopy(tag ? `${repo}:${tag}` : image.Id, "Image reference");
      },
    },
    ...tabMeta.map((item) => ({
      id: `image.tab.${item.key}`,
      group: "Tabs",
      label: `Show ${item.label} tab`,
      keywords: `tab ${item.label} image`,
      icon: item.icon,
      badge: tab === item.key ? "current" : undefined,
      disabled: !image,
      action: () => setTab(item.key),
    })),
  ]);

  if (inspect.isLoading) {
    return (
      <div style={{ display: "flex", justifyContent: "center", paddingTop: 120 }}>
        <Spin />
      </div>
    );
  }

  if (!image) {
    return (
      <Result
        status="404"
        title="Image not found"
        subTitle={inspect.error?.message ?? "It may have been removed."}
        extra={
          <Button icon={<ArrowLeftOutlined />} onClick={() => void navigate("/images")}>
            Back to images
          </Button>
        }
      />
    );
  }

  return (
    <div>
      <ImageDetailHeader
        image={image}
        title={title}
        repo={repo}
        tag={tag}
        tags={tags}
        sortedTags={sortedTags}
        usedTags={usedTags}
        containers={containers}
        layerCount={layerCount}
        withContent={withContent}
        historyLoading={history.isLoading}
        tab={tab}
        deleting={remove.isPending}
        onBack={() => void navigate("/images")}
        onDelete={confirmDelete}
        onTabChange={setTab}
        onCopy={onCopy}
      />

      <TabTransition tabKey={tab} className="page detail-body">
        {tab === "overview" ? (
          <OverviewTab
            image={image}
            tag={tag ?? "latest"}
            repo={repo}
            layerCount={layerCount}
            withContent={withContent}
            onCopy={onCopy}
          />
        ) : tab === "build" ? (
          <BuildTab
            name={tag ? `${repo}:${tag}` : shortId(image.Id)}
            layers={history.data}
            loading={history.isLoading}
            error={history.error?.message}
            image={image}
            onCopy={onCopy}
          />
        ) : (
          <ContainersTab containers={containers} />
        )}
      </TabTransition>
    </div>
  );
}
