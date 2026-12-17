import React from 'react';

interface WorkspaceSkeletonProps {
  fullScreen?: boolean;
}

export const WorkspaceSkeleton: React.FC<WorkspaceSkeletonProps> = ({
  fullScreen = false,
}) => {
  const content = (
    <div
      aria-busy="true"
      aria-label="Loading workspace view"
      className="space-y-6 max-w-[1480px] w-full mx-auto animate-pulse"
    >
      {/* Header Title Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2.5">
          <div className="h-7 w-56 rounded-xl bg-[#EAE6DF] dark:bg-[#1A1F54]" />
          <div className="h-4 w-80 max-w-full rounded-lg bg-[#F0ECE6] dark:bg-[#141842]" />
        </div>
        <div className="h-10 w-36 rounded-xl bg-[#EAE6DF] dark:bg-[#1A1F54]" />
      </div>

      {/* 4 KPI Summary Cards Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/20 p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-24 rounded-md bg-[#EAE6DF] dark:bg-[#1A1F54]" />
              <div className="h-8 w-8 rounded-xl bg-[#F0ECE6] dark:bg-[#141842]" />
            </div>
            <div className="h-7 w-20 rounded-lg bg-[#EAE6DF] dark:bg-[#1A1F54]" />
            <div className="h-3 w-32 rounded-md bg-[#F3F1EC] dark:bg-[#141842]" />
          </div>
        ))}
      </div>

      {/* Primary Data Table / Card Skeleton */}
      <div className="rounded-3xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/20 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#ECE9E2] dark:border-purple-500/15">
          <div className="h-9 w-64 max-w-full rounded-xl bg-[#F0ECE6] dark:bg-[#141842]" />
          <div className="flex items-center gap-2">
            <div className="h-9 w-24 rounded-xl bg-[#F0ECE6] dark:bg-[#141842]" />
            <div className="h-9 w-28 rounded-xl bg-[#EAE6DF] dark:bg-[#1A1F54]" />
          </div>
        </div>

        <div className="space-y-3">
          {[0, 1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="h-11 w-full rounded-xl bg-[#FAF9F7] dark:bg-[#11153A] border border-[#ECE9E2]/70 dark:border-purple-500/10 flex items-center justify-between px-4 gap-4"
            >
              <div className="h-3.5 w-1/3 rounded-md bg-[#EAE6DF] dark:bg-[#1A1F54]" />
              <div className="h-3.5 w-1/5 rounded-md bg-[#F0ECE6] dark:bg-[#141842]" />
              <div className="h-6 w-20 rounded-lg bg-[#EAE6DF] dark:bg-[#1A1F54]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  if (!fullScreen) return content;

  return (
    <div className="min-h-screen bg-[#FAF9F7] dark:bg-[#07081B] p-6 sm:p-8">
      {content}
    </div>
  );
};
