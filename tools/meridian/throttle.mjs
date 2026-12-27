// All cold-cache measured tests use the same 1.6 Mbps, 150 ms network.
export const network = {offline:false,latency:150,downloadThroughput:1600*1000/8,uploadThroughput:750*1000/8,connectionType:'cellular4g'};
export const cpu=4;
export async function constrain(context,page) {
    const client=await context.newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions',network);
    await client.send('Emulation.setCPUThrottlingRate',{rate:cpu});
}

// The direct check and its report must agree on the exact set of addresses.
export const passagePaths=[
    '/library/genesis-woh/#c1p26',
    '/he/library/genesis-woh/#c1p26',
    '/library/quran/#c15p26',
    '/de/library/genesis-woh/#c48p8',
    '/library/genesis-woh/#c50p26',
    '/library/the-book-which-tells-the-truth/#c5p65',
    '/ja/library/extraterrestrials-took-me-to-their-planet/#c3p133',
];
