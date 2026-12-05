import { compareScenarios,compareSplit } from './insights.js';
self.onmessage = ({data}) => {
  try {
    const scenarios = compareScenarios(data);
    const split = compareSplit({...data,scenarios});
    self.postMessage({scenarios,split});
  } catch (error) { self.postMessage({error:error.message}); }
};
