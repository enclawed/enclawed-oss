import { r as describeImagesWithModel, t as describeImageWithModel } from "./image-runtime-vrdOYAgK.js";
import "./media-understanding-BCT6DTJ6.js";
//#region extensions/openrouter/media-understanding-provider.ts
const openrouterMediaUnderstandingProvider = {
	id: "openrouter",
	capabilities: ["image"],
	defaultModels: { image: "auto" },
	describeImage: describeImageWithModel,
	describeImages: describeImagesWithModel
};
//#endregion
export { openrouterMediaUnderstandingProvider as t };
