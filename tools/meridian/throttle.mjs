// All cold-cache measured tests use the same 1.6 Mbps, 150 ms network.
export const network = {offline:false,latency:150,downloadThroughput:1600*1000/8,uploadThroughput:750*1000/8,connectionType:'cellular4g'};
export const cpu=4;
export async function constrain(context,page) {
    const client=await context.newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions',network);
    await client.send('Emulation.setCPUThrottlingRate',{rate:cpu});
}
