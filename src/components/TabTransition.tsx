import { MotionConfig, type MotionStyle, motion } from "motion/react";
import type { ReactNode } from "react";
import { AppErrorBoundary } from "./boundaries";

/** Fades and lifts tab content in whenever `tabKey` changes. */
export default function TabTransition({
  tabKey,
  className,
  style,
  children,
}: {
  tabKey: string;
  className?: string;
  style?: MotionStyle;
  children: ReactNode;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        key={tabKey}
        {...(className !== undefined ? { className } : {})}
        {...(style !== undefined ? { style } : {})}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15, ease: "easeOut" }}
      >
        <AppErrorBoundary
          variant="tab"
          scope={`tab:${tabKey}`}
          title="This tab failed to render"
          resetKeys={[tabKey]}
        >
          {children}
        </AppErrorBoundary>
      </motion.div>
    </MotionConfig>
  );
}
