import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

export default buildModule('VeilBidModule', (m) => {
  const launchpad = m.contract('VeilBidLaunchpad');
  return { launchpad };
});
