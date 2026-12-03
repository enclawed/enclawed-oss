import { n as fetchWithSsrFGuard } from "./fetch-guard-M6UPpzMh.js";
import "./ssrf-runtime-BYabTPUe.js";
import { a as DEFAULT_FETCH_TIMEOUT_MS } from "./oauth.shared-WpL8XZ5z.js";
//#region extensions/google/oauth.http.ts
async function fetchWithTimeout(url, init, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
	const { response, release } = await fetchWithSsrFGuard({
		url,
		init,
		timeoutMs
	});
	try {
		const body = await response.arrayBuffer();
		return new Response(body, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers
		});
	} finally {
		await release();
	}
}
//#endregion
export { fetchWithTimeout as t };
