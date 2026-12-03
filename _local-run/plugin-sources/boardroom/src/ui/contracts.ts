import type { RoomDetail } from "../api/types.js";
export interface DiscussionRegionProps {
  companyId: string;
  detail: RoomDetail;
  refreshKey: number;
}
export type { RoundListResponse, MessageView } from "../api/types.js";
export type { BoardroomApi } from "./api.js";
export type {
  MemoryResponse,
  WrapupsResponse,
  RoundUsageResponse,
  WrapupView,
  WrapupTask,
} from "../api/types.js";
